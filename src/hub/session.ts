/**
 * One session per active hub: authenticated requests, live topics and reconnecting.
 *
 * Feature modules in src/hub describe what they need as a Feed. On every (re)connect
 * the session first subscribes to all topics and holds their events, then loads each
 * feed once and replays what arrived meanwhile, so no change between load and
 * subscription is lost. It does this at start, after the live connection drops, after
 * a hub switch and when the app returns from the background.
 *
 * When the live connection is slow to open (a proxy that buffers the event stream), the
 * feeds load without it after a short grace period, and load again once it opens.
 *
 * A feed the hub refuses (a missing collection, a rule this user fails) does not hold
 * back the others: it is retried on its own schedule, and its events are dropped until
 * it loads.
 */
import { RealtimeLink, subscriptionKey } from './realtime';
import type { HttpMethod, Transport } from './transport';
import type { ActionProblem, ConnectionState } from './types';
import type { UserRecord } from './records';

export type RequestResult<T> =
  { ok: true; data: T } | { ok: false; problem: ActionProblem; status?: number };

export interface SessionRequest {
  path: string;
  method?: HttpMethod;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
}

export interface RecordEvent {
  action: 'create' | 'update' | 'delete';
  record: unknown;
}

export interface FeedTopic {
  /** PocketBase topic, such as `systems/*` or `rt_metrics`. */
  topic: string;
  query?: Record<string, string>;
  /**
   * The hub may refuse it, as `rt_metrics` for a system it is still adding. A refused request
   * is then sent again without droppable topics, which are retried later on their own.
   */
  droppable?: boolean;
  onEvent(event: RecordEvent): void;
}

export interface FeedContext {
  hubId: string;
  /** Authenticated request; resolves `cancelled` once this load is superseded. */
  request<T = unknown>(request: SessionRequest): Promise<RequestResult<T>>;
  /** Whether results of this load may still be applied. */
  isCurrent(): boolean;
}

export type LoadResult = { ok: true } | { ok: false; problem: ActionProblem };

export interface Feed {
  name: string;
  /**
   * Fetches everything once. Events that arrive while it runs are applied after it
   * finishes; earlier ones are already part of its answer. At most one load of a feed
   * runs at a time.
   */
  load(ctx: FeedContext): Promise<LoadResult>;
  topics?: readonly FeedTopic[];
}

export interface SessionEvents {
  onState(state: ConnectionState): void;
  /** Every feed loaded successfully at this time. */
  onLoaded(time: number): void;
  /** The hub issued a new token, for example on refresh. */
  onToken(token: string, user: UserRecord): void;
  /** The hub rejected the saved token. */
  onSignInRequired(): void;
}

export interface SessionOptions {
  transport: Transport;
  hubId: string;
  baseUrl: string;
  loadToken(): Promise<string | null>;
  events: SessionEvents;
  now(): number;
}

/** Delays between reconnect attempts, and between retries of a feed the hub refused. */
export const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000] as const;
/** After this many failed attempts in a row a hub reached before counts as unreachable. */
export const FAILURES_BEFORE_UNREACHABLE = 3;
/** A live connection that lasted this long was healthy: failures start counting anew. */
export const HEALTHY_AFTER_MS = 60_000;
/** How long loading waits for the live connection before going ahead without it. */
export const CONNECT_GRACE_MS = 3_000;
/** Refresh a token that expires within this time. */
const REFRESH_WITHIN_MS = 3 * 24 * 60 * 60 * 1000;

export function tokenExpiry(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function problemForStatus(status: number): ActionProblem {
  if (status === 403) return 'forbidden';
  if (status === 404) return 'notFound';
  return 'unexpected';
}

/** PocketBase errors look like `{ status, message, data }`; a proxy's do not. */
function isPocketBaseError(status: number, data: unknown): boolean {
  const body = data as { status?: unknown; message?: unknown } | null;
  return body !== null && body?.status === status && typeof body.message === 'string';
}

const retryDelay = (attempt: number) =>
  RETRY_DELAYS_MS[Math.min(Math.max(attempt, 1) - 1, RETRY_DELAYS_MS.length - 1)]!;

interface HeldEvent {
  topic: FeedTopic;
  event: RecordEvent;
}

type Phase = 'idle' | 'connecting' | 'loading' | 'ready';

export class HubSession {
  readonly hubId: string;
  private readonly opts: SessionOptions;
  private readonly feeds = new Set<Feed>();
  /** Feeds loaded in this generation; events for the others are held. */
  private loaded = new Set<Feed>();
  /** Feeds with a load in flight. */
  private loading = new Set<Feed>();
  /** Feeds the hub refused in this generation, waiting for their retry. */
  private refused = new Set<Feed>();
  private refusedTimers = new Map<Feed, ReturnType<typeof setTimeout>>();
  /** Refusals in a row per feed, across reconnects; sets its retry delay. */
  private readonly refusals = new Map<Feed, number>();
  private held = new Map<Feed, HeldEvent[]>();
  private sentSubscriptions = '';
  /** Droppable topics left out after the hub refused them, and when to try them again. */
  private dropped = new Set<string>();
  private droppedRetry: ReturnType<typeof setTimeout> | null = null;
  private droppedAttempts = 0;
  /** Serialises subscription requests so the last one sent is the newest. */
  private subscribing: Promise<unknown> = Promise.resolve();
  /** The running load loop, if any. */
  private settling: Promise<void> | null = null;
  /** Bumped when the live connection opens late: loads started before it are stale. */
  private streamEpoch = 0;
  private token: string | null = null;
  private tokenLoaded = false;
  private refreshing: Promise<'ok' | 'rejected' | 'unreachable'> | null = null;
  /** Bumped whenever a cycle is superseded; stale work checks it. */
  private generation = 0;
  private abort = new AbortController();
  /** Aborted only on dispose, for actions that outlive a reconnect. */
  private readonly lifetime = new AbortController();
  private link: RealtimeLink | null = null;
  private phase: Phase = 'idle';
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private healthyTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  /** The hub answered at least once in this session. */
  private reached = false;
  private state: ConnectionState = 'connecting';
  private running = false;
  private disposed = false;
  private signInRequired = false;

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.hubId = opts.hubId;
  }

  get connection(): ConnectionState {
    return this.state;
  }

  /** Adds a feed; while running it is subscribed and loaded at once. */
  attach(feed: Feed): void {
    if (this.feeds.has(feed)) return;
    this.feeds.add(feed);
    // While connecting, the cycle picks the feed up itself.
    if (this.running && (this.phase === 'loading' || this.phase === 'ready')) {
      void this.settle(this.generation);
    }
  }

  detach(feed: Feed): void {
    if (!this.feeds.delete(feed)) return;
    this.loaded.delete(feed);
    this.held.delete(feed);
    this.refused.delete(feed);
    this.refusals.delete(feed);
    const timer = this.refusedTimers.get(feed);
    if (timer) clearTimeout(timer);
    this.refusedTimers.delete(feed);
    // A loop still loading updates the topics before it finishes.
    if (this.running && this.phase === 'ready' && this.link?.clientId) {
      void this.subscribe(this.generation);
    }
  }

  /** Starts or restarts: subscribe, load every feed once, replay held events. */
  resume(): void {
    if (this.disposed || this.signInRequired) return;
    this.running = true;
    this.failures = 0;
    void this.cycle(this.state === 'live' ? 'reconnecting' : 'connecting');
  }

  /** Closes the live connection and drops work in flight, for the background. */
  suspend(): void {
    if (this.disposed) return;
    this.running = false;
    this.stopWork();
    if (!this.signInRequired) this.setState('background');
  }

  dispose(): void {
    this.disposed = true;
    this.running = false;
    this.stopWork();
    this.lifetime.abort();
  }

  /** Authenticated request outside of a feed, such as pausing a system. */
  request<T = unknown>(request: SessionRequest): Promise<RequestResult<T>> {
    return this.send<T>(request, () => !this.disposed, this.lifetime.signal);
  }

  private stopWork(): void {
    this.generation++;
    this.abort.abort();
    this.abort = new AbortController();
    this.link?.close();
    this.link = null;
    this.phase = 'idle';
    this.loaded = new Set();
    this.loading = new Set();
    this.refused = new Set();
    for (const timer of this.refusedTimers.values()) clearTimeout(timer);
    this.refusedTimers = new Map();
    this.held = new Map();
    this.settling = null;
    this.sentSubscriptions = '';
    this.dropped = new Set();
    if (this.droppedRetry) clearTimeout(this.droppedRetry);
    this.droppedRetry = null;
    this.droppedAttempts = 0;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.healthyTimer) clearTimeout(this.healthyTimer);
    this.healthyTimer = null;
  }

  private setState(state: ConnectionState): void {
    if (this.disposed || this.state === state) return;
    this.state = state;
    this.opts.events.onState(state);
  }

  private isCurrent(gen: number): boolean {
    return !this.disposed && gen === this.generation;
  }

  private context(gen: number): FeedContext {
    const isCurrent = () => this.isCurrent(gen);
    const signal = this.abort.signal;
    return {
      hubId: this.hubId,
      isCurrent,
      request: <T>(req: SessionRequest) => this.send<T>(req, isCurrent, signal),
    };
  }

  private async cycle(pendingState: ConnectionState): Promise<void> {
    this.stopWork();
    const gen = this.generation;
    // Keep showing a failure state while retrying instead of flickering.
    const keep: ConnectionState[] = ['unreachable', 'reconnecting', 'polling'];
    if (!keep.includes(this.state)) this.setState(pendingState);
    this.phase = 'connecting';

    const token = await this.currentToken();
    if (!this.isCurrent(gen)) return;
    if (token === null) return this.rejectSignIn();

    const expiry = tokenExpiry(token);
    if (expiry !== null && expiry - this.opts.now() < REFRESH_WITHIN_MS) {
      const refreshed = await this.refresh();
      if (!this.isCurrent(gen)) return;
      if (refreshed === 'rejected') return this.rejectSignIn();
      if (refreshed === 'unreachable') return this.fail(gen, false);
    }

    // 1. Subscribe first, holding events, so nothing between load and subscription is
    //    lost; but do not let a slow stream keep the data from showing.
    await this.connect(gen);
    if (!this.isCurrent(gen)) return;

    // 2. Load every feed once and replay what was held.
    this.phase = 'loading';
    await this.settle(gen);
  }

  /**
   * Opens the stream. Resolves once subscribed, once it failed, or after the grace
   * period; a stream that opens later triggers a fresh load.
   */
  private connect(gen: number): Promise<void> {
    return new Promise((resolve) => {
      let waiting = true;
      const done = () => {
        if (!waiting) return;
        waiting = false;
        clearTimeout(grace);
        resolve();
      };
      const grace = setTimeout(done, CONNECT_GRACE_MS);
      this.link = new RealtimeLink(this.opts.transport, this.opts.baseUrl, {
        onConnect: () => {
          if (gen !== this.generation) return done();
          if (waiting) {
            void this.subscribe(gen).then((ok) => {
              if (!ok && gen === this.generation) this.dropLink();
              done();
            });
          } else {
            this.lateConnect(gen);
          }
        },
        onEvent: (key, data) => {
          if (gen !== this.generation) return;
          this.dispatch(key, data);
        },
        onEnd: (reason) => {
          if (gen !== this.generation) return done();
          this.link = null;
          if (waiting) return done();
          this.onStreamEnd(gen, reason);
        },
      });
    });
  }

  /** The stream opened after loading went ahead without it: load everything again. */
  private lateConnect(gen: number): void {
    this.streamEpoch++;
    this.loaded = new Set();
    this.held = new Map();
    if (this.phase === 'loading' || this.phase === 'ready') void this.settle(gen);
  }

  private dropLink(): void {
    this.link?.close();
    this.link = null;
  }

  private dispatch(key: string, data: unknown): void {
    const event = data as RecordEvent | null;
    if (!event || typeof event !== 'object') return;
    for (const feed of this.feeds) {
      if (this.refused.has(feed)) continue;
      for (const topic of feed.topics ?? []) {
        if (subscriptionKey(topic.topic, topic.query) !== key) continue;
        if (this.loaded.has(feed)) {
          topic.onEvent(event);
        } else {
          const held = this.held.get(feed) ?? [];
          held.push({ topic, event });
          this.held.set(feed, held);
        }
      }
    }
  }

  private pending(): Feed[] {
    return [...this.feeds].filter(
      (f) => !this.loaded.has(f) && !this.loading.has(f) && !this.refused.has(f),
    );
  }

  /** Runs the load loop, or joins the one already running. */
  private settle(gen: number): Promise<void> {
    this.settling ??= this.settleLoop(gen);
    return this.settling;
  }

  /**
   * Subscribes and loads pending feeds until none is left, including feeds attached
   * meanwhile, then updates the topics once more for feeds detached meanwhile.
   */
  private async settleLoop(gen: number): Promise<void> {
    for (;;) {
      const missing = this.pending();
      if (this.link?.clientId && !(await this.subscribe(gen))) {
        if (this.isCurrent(gen)) this.dropLink();
      }
      if (!this.isCurrent(gen)) return;
      if (missing.length === 0) {
        if (this.pending().length > 0) continue;
        this.settling = null;
        return this.settled(gen);
      }
      const results = await Promise.all(missing.map((feed) => this.load(feed, gen)));
      if (!this.isCurrent(gen)) return;
      if (results.some((r) => !r.ok && r.problem === 'signInRequired')) {
        this.settling = null;
        return;
      }
      if (results.some((r) => !r.ok && r.problem === 'unreachable')) {
        this.settling = null;
        return this.fail(gen, false);
      }
    }
  }

  /** Every feed that can load has loaded. */
  private settled(gen: number): void {
    this.phase = 'ready';
    this.reached = true;
    if (this.refused.size === 0) this.opts.events.onLoaded(this.opts.now());
    if (this.link?.clientId) {
      if (this.state !== 'live') {
        this.setState('live');
        if (this.healthyTimer) clearTimeout(this.healthyTimer);
        this.healthyTimer = setTimeout(() => {
          this.healthyTimer = null;
          this.failures = 0;
        }, HEALTHY_AFTER_MS);
      }
    } else if (this.link) {
      // Loads work; the stream may still open. If it fails, onStreamEnd retries.
      this.setState('polling');
    } else if (!this.retryTimer) {
      // Loads work but live updates do not: keep refreshing on the retry schedule.
      this.fail(gen, true);
    }
  }

  private async load(feed: Feed, gen: number): Promise<LoadResult> {
    const epoch = this.streamEpoch;
    this.loading.add(feed);
    // Events from before the request are already part of its answer: replaying them
    // afterwards would put an older state over a newer one.
    this.held.delete(feed);
    let result: LoadResult;
    try {
      result = await feed.load(this.context(gen));
    } finally {
      if (gen === this.generation) this.loading.delete(feed);
    }
    if (!this.isCurrent(gen) || !this.feeds.has(feed)) return result;
    if (epoch !== this.streamEpoch) return result; // Started before the stream: load again.
    if (result.ok) {
      this.loaded.add(feed);
      this.refusals.delete(feed);
      const held = this.held.get(feed) ?? [];
      this.held.delete(feed);
      for (const { topic, event } of held) topic.onEvent(event);
    } else if (result.problem !== 'unreachable' && result.problem !== 'signInRequired') {
      this.refuse(feed, gen);
    }
    return result;
  }

  /** The hub refused a feed: drop its events and try it again later. */
  private refuse(feed: Feed, gen: number): void {
    this.refused.add(feed);
    this.held.delete(feed);
    const attempt = (this.refusals.get(feed) ?? 0) + 1;
    this.refusals.set(feed, attempt);
    const timer = setTimeout(() => {
      this.refusedTimers.delete(feed);
      if (!this.isCurrent(gen) || !this.running) return;
      this.refused.delete(feed);
      if (this.phase === 'loading' || this.phase === 'ready') void this.settle(gen);
    }, retryDelay(attempt));
    this.refusedTimers.set(feed, timer);
  }

  private onStreamEnd(gen: number, reason: 'ended' | 'error'): void {
    // While loading, the loop notices the missing link when it finishes.
    if (gen !== this.generation || !this.running || this.phase !== 'ready') return;
    const wasLive = this.state === 'live';
    const healthy = wasLive && this.healthyTimer === null;
    if (reason === 'ended' && healthy) {
      // A clean close after a healthy while, such as the hub's idle limit: reconnect now.
      this.setState('reconnecting');
      void this.cycle('reconnecting');
    } else if (wasLive) {
      // An error, or streams that keep closing soon after subscribing: back off.
      this.setState('reconnecting');
      this.fail(gen, false);
    } else {
      // The stream never opened, but loads worked.
      this.fail(gen, true);
    }
  }

  /** Sends the current topics if they changed; false when the hub refused. */
  private subscribe(gen: number): Promise<boolean> {
    const run = this.subscribing.then(() => this.sendSubscriptions(gen));
    this.subscribing = run.catch(() => undefined);
    return run;
  }

  private async sendSubscriptions(gen: number): Promise<boolean> {
    const clientId = this.link?.clientId;
    if (!clientId || !this.isCurrent(gen)) return false;
    const keys = new Set<string>();
    const droppable = new Set<string>();
    for (const feed of this.feeds) {
      for (const topic of feed.topics ?? []) {
        const key = subscriptionKey(topic.topic, topic.query);
        keys.add(key);
        if (topic.droppable) droppable.add(key);
      }
    }
    const subscriptions = [...keys].filter((k) => !this.dropped.has(k)).sort();
    const signature = `${clientId}|${subscriptions.join('|')}`;
    if (signature === this.sentSubscriptions) return true;
    const result = await this.send(
      { path: '/api/realtime', method: 'POST', body: { clientId, subscriptions } },
      () => this.isCurrent(gen),
      this.abort.signal,
    );
    if (result.ok && this.isCurrent(gen)) {
      this.sentSubscriptions = signature;
      if (subscriptions.some((k) => droppable.has(k))) this.droppedAttempts = 0;
    }
    const refused = !result.ok && (result.problem === 'notFound' || result.problem === 'forbidden');
    const toDrop = subscriptions.filter((k) => droppable.has(k));
    if (refused && toDrop.length > 0 && this.isCurrent(gen)) {
      // Keep the connection for the other topics; try the droppable ones again later.
      for (const key of toDrop) this.dropped.add(key);
      this.droppedRetry ??= setTimeout(() => {
        this.droppedRetry = null;
        this.dropped = new Set();
        if (this.isCurrent(gen)) void this.subscribe(gen);
      }, retryDelay(++this.droppedAttempts));
      return this.sendSubscriptions(gen);
    }
    return result.ok;
  }

  /**
   * Schedules the next attempt with backoff. `loadsWork`: the hub answers and only live
   * updates fail. Otherwise a hub reached before counts as unreachable only after
   * several failures, since networks are often not ready right after the app returns.
   */
  private fail(gen: number, loadsWork: boolean): void {
    if (gen !== this.generation || this.disposed || !this.running) return;
    this.dropLink();
    this.failures++;
    if (loadsWork) {
      this.setState('polling');
    } else if (!this.reached || this.failures >= FAILURES_BEFORE_UNREACHABLE) {
      this.setState('unreachable');
    } else {
      this.setState('reconnecting');
    }
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (gen === this.generation && this.running) void this.cycle(this.state);
    }, retryDelay(this.failures));
  }

  private rejectSignIn(): void {
    if (this.signInRequired || this.disposed) return;
    this.signInRequired = true;
    this.running = false;
    this.stopWork();
    this.setState('signInRequired');
    this.opts.events.onSignInRequired();
  }

  private async currentToken(): Promise<string | null> {
    if (!this.tokenLoaded) {
      this.token = await this.opts.loadToken();
      this.tokenLoaded = true;
    }
    return this.token;
  }

  /** Confirms the token with the hub. Shared by concurrent callers. */
  private refresh(): Promise<'ok' | 'rejected' | 'unreachable'> {
    this.refreshing ??= (async () => {
      const token = await this.currentToken();
      if (token === null) return 'rejected' as const;
      const res = await this.opts.transport.send({
        baseUrl: this.opts.baseUrl,
        path: '/api/collections/users/auth-refresh',
        method: 'POST',
        token,
      });
      if (res.kind !== 'response') return 'unreachable' as const;
      // Only PocketBase itself can reject a token; a proxy or a restarting hub cannot.
      if (
        (res.status === 401 || res.status === 403 || res.status === 404) &&
        isPocketBaseError(res.status, res.data)
      ) {
        return 'rejected' as const;
      }
      const data = res.data as { token?: unknown; record?: UserRecord } | null;
      if (res.status !== 200 || typeof data?.token !== 'string' || !data.record) {
        return 'unreachable' as const;
      }
      this.token = data.token;
      if (!this.disposed) this.opts.events.onToken(data.token, data.record);
      return 'ok' as const;
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async send<T>(
    req: SessionRequest,
    isCurrent: () => boolean,
    signal: AbortSignal,
    retried = false,
  ): Promise<RequestResult<T>> {
    if (this.signInRequired) return { ok: false, problem: 'signInRequired' };
    const token = await this.currentToken();
    if (!isCurrent()) return { ok: false, problem: 'cancelled' };
    if (token === null) {
      this.rejectSignIn();
      return { ok: false, problem: 'signInRequired' };
    }
    const res = await this.opts.transport.send({
      baseUrl: this.opts.baseUrl,
      path: req.path,
      method: req.method,
      query: req.query,
      body: req.body,
      token,
      signal,
    });
    if (!isCurrent() || res.kind === 'cancelled') return { ok: false, problem: 'cancelled' };
    if (res.kind === 'network') return { ok: false, problem: 'unreachable' };
    if (res.status >= 200 && res.status < 300) return { ok: true, data: res.data as T };
    if ((res.status === 401 || res.status === 403) && !retried) {
      // An expired token or a missing permission: ask the hub which.
      const refreshed = await this.refresh();
      if (!isCurrent()) return { ok: false, problem: 'cancelled' };
      if (refreshed === 'rejected') {
        this.rejectSignIn();
        return { ok: false, problem: 'signInRequired' };
      }
      if (refreshed === 'unreachable') return { ok: false, problem: 'unreachable' };
      return this.send<T>(req, isCurrent, signal, true);
    }
    if (res.status === 429 || res.status >= 500 || !isPocketBaseError(res.status, res.data)) {
      // Rate limits, server errors and answers from something other than PocketBase.
      return { ok: false, problem: 'unreachable', status: res.status };
    }
    return { ok: false, problem: problemForStatus(res.status), status: res.status };
  }
}

/** Reads every page of a collection. */
export async function listAll<T>(
  ctx: Pick<FeedContext, 'request'>,
  collection: string,
  query: { fields?: string; sort?: string; filter?: string; expand?: string },
): Promise<RequestResult<T[]>> {
  const perPage = 500;
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const res = await ctx.request<{ items?: T[] }>({
      path: `/api/collections/${collection}/records`,
      query: { ...query, page, perPage, skipTotal: 1 },
    });
    if (!res.ok) return res;
    const pageItems = Array.isArray(res.data?.items) ? res.data.items : [];
    items.push(...pageItems);
    if (pageItems.length < perPage) return { ok: true, data: items };
  }
}

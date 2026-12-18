/**
 * A fake hub behind the Transport edge, for unit tests. It answers the routes the hub
 * module uses roughly the way PocketBase 0.3x with Beszel 0.21 does, and lets tests hold
 * requests, drop the network and push live events.
 */
import type { AlertRecord, SystemDetailsRecord, SystemRecord } from '../records';
import type {
  EventStream,
  EventStreamHandlers,
  Transport,
  TransportRequest,
  TransportResponse,
} from '../transport';

export interface FakeUser {
  id: string;
  email: string;
  password: string;
  role: 'admin' | 'user' | 'readonly';
  mfa: boolean;
}

interface Held {
  request: TransportRequest;
  release(): void;
}

interface FakeStream {
  hub: FakeHub;
  handlers: EventStreamHandlers;
  clientId: string;
  subscriptions: string[];
  open: boolean;
}

const json = (status: number, data: unknown): TransportResponse => ({
  kind: 'response',
  status,
  data,
  text: JSON.stringify(data),
});

/** An error as PocketBase sends it. */
const pbError = (status: number, message: string): TransportResponse =>
  json(status, { data: {}, message, status });

let tokenCounter = 0;
let clientCounter = 0;

export class FakeHub {
  readonly url: string;
  version: string | null = '0.21.2';
  /** Whether the dashboard page shows the version before sign-in. */
  publicVersion = true;
  reachable = true;
  /** False makes it some other web server. */
  isBeszel = true;
  rateLimited = false;
  systems = new Map<string, SystemRecord>();
  alerts = new Map<string, AlertRecord & { user: string }>();
  details = new Map<string, SystemDetailsRecord>();
  /** Fixed answers by "METHOD path", for proxies and odd hubs. */
  readonly overrides = new Map<string, TransportResponse>();
  /** Extra routes for signed-in requests, tried before the built-in ones; null passes on. */
  readonly routes: ((
    req: TransportRequest,
    line: string,
    user: FakeUser,
  ) => TransportResponse | null)[] = [];
  readonly users = new Map<string, FakeUser>();
  readonly tokens = new Map<string, string>(); // token -> user id
  readonly otps = new Map<string, { email: string; code: string }>();
  readonly mfas = new Set<string>();
  readonly log: string[] = [];
  private holds: { match: string; queue: Held[] }[] = [];
  readonly streams: FakeStream[] = [];

  constructor(url: string) {
    this.url = url;
  }

  addUser(user: Partial<FakeUser> & { email: string; password: string }): FakeUser {
    const full: FakeUser = {
      id: `u${this.users.size + 1}`,
      role: 'admin',
      mfa: false,
      ...user,
    };
    this.users.set(full.id, full);
    return full;
  }

  addSystem(record: SystemRecord): void {
    this.systems.set(record.id, record);
  }

  /** Every token issued so far stops working. */
  revokeTokens(): void {
    this.tokens.clear();
  }

  /** Holds requests whose "METHOD path" starts with `match` until released. */
  hold(match: string): Held[] {
    const entry = { match, queue: [] as Held[] };
    this.holds.push(entry);
    return entry.queue;
  }

  stopHolding(): void {
    this.holds = [];
  }

  openStreams(): FakeStream[] {
    return this.streams.filter((s) => s.open);
  }

  /** Sends PB_CONNECT on streams that have not had it yet. */
  connectStreams(): void {
    for (const stream of this.openStreams()) {
      if (stream.clientId) continue;
      stream.clientId = `client${++clientCounter}`;
      stream.handlers.onOpen();
      stream.handlers.onEvent(
        'PB_CONNECT',
        JSON.stringify({ clientId: stream.clientId }),
        stream.clientId,
      );
    }
  }

  /** Pushes a record change to every stream subscribed to `<collection>/*`. */
  emit(collection: string, action: 'create' | 'update' | 'delete', record: object): void {
    for (const stream of this.openStreams()) {
      for (const key of stream.subscriptions) {
        if (key === `${collection}/*` || key.startsWith(`${collection}/*?`)) {
          stream.handlers.onEvent(key, JSON.stringify({ action, record }), stream.clientId);
        }
      }
    }
  }

  /** Ends every open stream, as a network failure or a clean close by the hub. */
  dropStreams(reason: 'ended' | 'error' = 'error'): void {
    for (const stream of this.openStreams()) {
      stream.open = false;
      stream.handlers.onEnd(reason);
    }
  }

  async handle(req: TransportRequest): Promise<TransportResponse> {
    const line = `${req.method ?? 'GET'} ${req.path}`;
    this.log.push(line);
    const hold = this.holds.find((h) => line.startsWith(h.match));
    if (hold) {
      await new Promise<void>((resolve) => hold.queue.push({ request: req, release: resolve }));
    }
    if (req.signal?.aborted) return { kind: 'cancelled' };
    if (!this.reachable) return { kind: 'network' };
    const override = this.overrides.get(line);
    if (override) return override;
    return this.route(req, line);
  }

  private userFor(req: TransportRequest): FakeUser | null {
    const id = req.token ? this.tokens.get(req.token) : undefined;
    return id ? (this.users.get(id) ?? null) : null;
  }

  private issue(user: FakeUser): TransportResponse {
    const token = `token${++tokenCounter}`;
    this.tokens.set(token, user.id);
    const { password: _password, mfa: _mfa, ...record } = user;
    return json(200, { token, record });
  }

  private route(req: TransportRequest, line: string): TransportResponse {
    const body = (req.body ?? {}) as Record<string, string>;
    if (!this.isBeszel) {
      return { kind: 'response', status: 404, data: null, text: '<h1>Not found</h1>' };
    }
    if (line === 'GET /') {
      const info = this.publicVersion ? `,"HUB_VERSION":"${this.version}"` : '';
      const html = `<script>globalThis.BESZEL = {"BASE_PATH":"/"${info}}</script>`;
      return { kind: 'response', status: 200, data: null, text: html };
    }
    if (line === 'GET /api/beszel/first-run') return json(200, { firstRun: false });
    if (this.rateLimited && line.startsWith('POST /api/collections/users/')) {
      return pbError(429, 'Too Many Requests.');
    }
    if (line === 'POST /api/collections/users/auth-with-password') {
      const user = [...this.users.values()].find((u) => u.email === body.identity);
      if (!user || user.password !== body.password) {
        return pbError(400, 'Failed to authenticate.');
      }
      if (user.mfa) {
        const mfaId = `mfa${this.mfas.size + 1}`;
        this.mfas.add(mfaId);
        return json(401, { mfaId });
      }
      return this.issue(user);
    }
    if (line === 'POST /api/collections/users/request-otp') {
      const otpId = `otp${this.otps.size + 1}`;
      this.otps.set(otpId, { email: body.email ?? '', code: '123456' });
      return json(200, { otpId });
    }
    if (line === 'POST /api/collections/users/auth-with-otp') {
      const otp = this.otps.get(body.otpId ?? '');
      const user = [...this.users.values()].find((u) => u.email === otp?.email);
      if (!otp || !user || otp.code !== body.password || !this.mfas.has(body.mfaId ?? '')) {
        return pbError(400, 'Failed to authenticate.');
      }
      return this.issue(user);
    }
    const user = this.userFor(req);
    if (line === 'POST /api/collections/users/auth-refresh') {
      return user ? this.issue(user) : pbError(401, 'The request requires valid token.');
    }
    if (!user) return pbError(401, 'The request requires valid record authorization.');
    for (const extra of this.routes) {
      const res = extra(req, line, user);
      if (res) return res;
    }

    if (line === 'GET /api/beszel/info') {
      return json(200, this.version === null ? {} : { key: 'ssh-ed25519 AAAA', v: this.version });
    }
    if (line === 'GET /api/collections/systems/records') {
      return json(200, { items: [...this.systems.values()], page: 1 });
    }
    if (line === 'GET /api/collections/system_details/records') {
      return json(200, { items: [...this.details.values()], page: 1 });
    }
    if (line === 'GET /api/collections/alerts/records') {
      const items = [...this.alerts.values()]
        .filter((a) => a.user === user.id)
        .map(({ user: _user, ...a }) => a);
      return json(200, { items, page: 1 });
    }
    const patch = /^PATCH \/api\/collections\/systems\/records\/(.+)$/.exec(line);
    if (patch) {
      const system = this.systems.get(decodeURIComponent(patch[1]!));
      if (!system || user.role === 'readonly') {
        return pbError(404, "The requested resource wasn't found.");
      }
      const updated = { ...system, status: body.status };
      this.systems.set(updated.id, updated);
      this.emit('systems', 'update', updated);
      return json(200, updated);
    }
    if (line === 'POST /api/realtime') {
      const stream = this.streams.find((s) => s.clientId === body.clientId && s.open);
      if (!stream) return pbError(404, 'Missing or invalid client id.');
      stream.subscriptions = (req.body as { subscriptions: string[] }).subscriptions;
      return { kind: 'response', status: 204, data: null, text: '' };
    }
    return pbError(404, 'Not found.');
  }
}

/** Several fake hubs by address, as one Transport. */
export class FakeNetwork implements Transport {
  readonly hubs = new Map<string, FakeHub>();

  addHub(url: string): FakeHub {
    const hub = new FakeHub(url);
    this.hubs.set(url, hub);
    return hub;
  }

  send(req: TransportRequest): Promise<TransportResponse> {
    const hub = this.hubs.get(req.baseUrl);
    if (!hub) return Promise.resolve({ kind: 'network' });
    return hub.handle(req);
  }

  openEvents(url: string, handlers: EventStreamHandlers): EventStream {
    const base = url.replace(/\/api\/realtime$/, '');
    const hub = this.hubs.get(base);
    const stream: FakeStream | null = hub
      ? { hub, handlers, clientId: '', subscriptions: [], open: true }
      : null;
    if (hub && stream) {
      hub.log.push('STREAM /api/realtime');
      hub.streams.push(stream);
      if (!hub.reachable) {
        stream.open = false;
        queueMicrotask(() => handlers.onEnd('error'));
      }
    } else {
      queueMicrotask(() => handlers.onEnd('error'));
    }
    return {
      close: () => {
        if (stream) stream.open = false;
      },
    };
  }
}

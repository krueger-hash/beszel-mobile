import { checkAddress, labelFor } from './address';
import * as auth from './auth';
import { createHubHooks, type HubHooks } from './hooks';
import { LiveSystems, orderSystemIds, type FrameScheduler } from './live-systems';
import { SYSTEM_FIELDS, toRole } from './records';
import { HubSession, type Feed, type RequestResult, type SessionRequest } from './session';
import {
  clearHubData,
  readCachedSystems,
  readSavedHubs,
  tokenKey,
  writeSavedHubs,
  type KeyValueStore,
  type SecretStore,
} from './storage';
import { createHubStore, type HubState } from './store';
import type { Transport } from './transport';
import type {
  ActionResult,
  AddressCheck,
  CodeChallenge,
  ConnectionState,
  ResendCodeResult,
  SavedHub,
  SignInResult,
} from './types';

export type AppStateName = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';

export interface AppStateSource {
  current(): AppStateName;
  subscribe(listener: (state: AppStateName) => void): () => void;
}

export interface HubDeps {
  transport: Transport;
  secrets: SecretStore;
  storage: KeyValueStore;
  appState: AppStateSource;
  /** Runs a callback before the next frame; returns a cancel function. */
  scheduleFrame: FrameScheduler;
  now(): number;
  createId(): string;
}

export interface SignInInput {
  /** What the person typed, or `url` from a successful address check. */
  address: string;
  email: string;
  password: string;
  /**
   * Plain http sends the password unencrypted. Without this, an http address fails with
   * `insecure`, so the UI can warn and ask before trying again with it set.
   */
  allowInsecure?: boolean;
  /**
   * The id of a saved hub this sign-in renews. If the sign-in ends on another saved hub,
   * such as another user on the same address, the replaced one is removed, so an expired
   * hub never stays behind. Carried through the code step in the challenge.
   */
  replaces?: string;
}

export interface Hub extends HubHooks {
  /** Starts following the app state and connects to the active hub. Returns `stop`. */
  start(): () => void;

  checkAddress(input: string): Promise<AddressCheck>;
  signIn(input: SignInInput): Promise<SignInResult>;
  submitCode(challenge: CodeChallenge, code: string): Promise<SignInResult>;
  resendCode(challenge: CodeChallenge): Promise<ResendCodeResult>;

  switchHub(hubId: string): void;
  /** Forgets a saved hub: its token, its cached data and its place in the list. */
  removeHub(hubId: string): Promise<void>;
  /** Loads everything again now instead of waiting for the next retry. */
  refresh(): void;

  pauseSystem(systemId: string): Promise<ActionResult>;
  resumeSystem(systemId: string): Promise<ActionResult>;
}

/** What feature modules inside src/hub use; not part of the app-facing interface. */
export interface HubCore extends Hub {
  /**
   * Adds a feed to every session: it subscribes, loads and replays held events, and does
   * so again after a reconnect, a hub switch and a return from the background.
   * Returns `detach`, which also reaches sessions created after this call.
   */
  attach(feed: Feed): () => void;
  /** Authenticated request against the active hub. */
  request<T = unknown>(request: SessionRequest): Promise<RequestResult<T>>;
  getState(): HubState;
  /** The hub module's key-value store. Keep a hub's data under its `hub.<id>.` prefix. */
  readonly storage: KeyValueStore;
  /** Called after every store commit. */
  subscribe(listener: (state: HubState) => void): () => void;
}

export function createHub(deps: HubDeps): HubCore {
  const { storage, secrets, transport } = deps;
  const saved = readSavedHubs(storage);
  const store = createHubStore({
    hubs: saved.hubs,
    activeHubId: null,
    connection: 'none',
    dataTime: null,
    systems: {},
    systemIds: [],
    alerts: [],
  });
  const feeds = new Set<Feed>();
  let live: LiveSystems | null = null;
  let session: HubSession | null = null;
  let started = false;
  let foreground = false;

  const activeHub = (): SavedHub | null => {
    const { hubs, activeHubId } = store.getState();
    return hubs.find((h) => h.id === activeHubId) ?? null;
  };

  const persistHubs = () => {
    const { hubs, activeHubId } = store.getState();
    writeSavedHubs(storage, { hubs: [...hubs], activeHubId });
  };

  const updateHub = (hubId: string, patch: Partial<SavedHub>) => {
    store.setState((s) => ({ hubs: s.hubs.map((h) => (h.id === hubId ? { ...h, ...patch } : h)) }));
    persistHubs();
  };

  const closeSession = (mode: 'persist' | 'discard') => {
    session?.dispose();
    session = null;
    live?.dispose(mode);
    live = null;
  };

  const openSession = () => {
    const hub = activeHub();
    if (!started || !foreground || !hub || session) return;
    if (hub.signInRequired) {
      store.setState({ connection: 'signInRequired' });
      return;
    }
    const current: HubSession = new HubSession({
      transport,
      hubId: hub.id,
      baseUrl: hub.url,
      now: deps.now,
      loadToken: () => secrets.get(tokenKey(hub.id)),
      events: {
        onState: (connection: ConnectionState) => {
          if (session !== current) return;
          const prev = store.getState();
          const leavingLive = prev.connection === 'live' && connection !== 'live';
          store.setState({
            connection,
            dataTime: connection === 'live' || leavingLive ? deps.now() : prev.dataTime,
          });
        },
        onToken: (token, user) => {
          void secrets.set(tokenKey(hub.id), token);
          updateHub(hub.id, { role: toRole(user.role), email: user.email ?? hub.email });
        },
        onLoaded: (time) => {
          if (session === current) store.setState({ dataTime: time });
        },
        onSignInRequired: () => updateHub(hub.id, { signInRequired: true }),
      },
    });
    session = current;
    for (const feed of live?.feeds ?? []) current.attach(feed);
    for (const feed of feeds) current.attach(feed);
    current.resume();
  };

  /** Shows the cached data of a hub at once, then connects to it. */
  const activate = (hubId: string | null) => {
    closeSession('persist');
    const hub = store.getState().hubs.find((h) => h.id === hubId) ?? null;
    store.setState({ activeHubId: hub?.id ?? null });
    persistHubs();
    if (!hub) {
      store.setState({
        connection: 'none',
        dataTime: null,
        systems: {},
        systemIds: [],
        alerts: [],
      });
      return;
    }
    const cached = readCachedSystems(storage, hub.id);
    live = new LiveSystems({
      hubId: hub.id,
      store,
      storage,
      scheduleFrame: deps.scheduleFrame,
      now: deps.now,
      cached,
    });
    const systems = live.initialSystems();
    const connection: ConnectionState = hub.signInRequired
      ? 'signInRequired'
      : foreground || !started
        ? 'connecting'
        : 'background';
    store.setState({
      systems,
      systemIds: orderSystemIds(systems),
      alerts: live.initialAlerts(),
      dataTime: cached?.savedAt ?? null,
      connection,
    });
    openSession();
  };

  activate(saved.activeHubId);

  const onAppState = (state: AppStateName) => {
    if (state === 'active') {
      if (foreground) return;
      foreground = true;
      if (session) session.resume();
      else openSession();
    } else if (state === 'background') {
      if (!foreground) return;
      foreground = false;
      session?.suspend();
      live?.persist();
    }
  };

  const completeSignIn = async (
    url: string,
    outcome: auth.AuthOutcome,
    replaces: string | undefined,
  ): Promise<SignInResult> => {
    if (outcome.status === 'codeRequired') {
      return replaces
        ? { status: 'codeRequired', challenge: { ...outcome.challenge, replaces } }
        : outcome;
    }
    if (outcome.status !== 'signedIn') return outcome;
    const { token, user, version } = outcome;
    const existing = store.getState().hubs.find((h) => h.url === url && h.userId === user.id);
    const hub: SavedHub = {
      id: existing?.id ?? deps.createId(),
      url,
      label: labelFor(url),
      insecure: url.startsWith('http:'),
      email: user.email ?? existing?.email ?? '',
      userId: user.id,
      role: toRole(user.role),
      version,
      signInRequired: false,
    };
    // Save the hub before its token, so that removing it meanwhile also finds the token.
    store.setState((s) => ({
      hubs: existing ? s.hubs.map((h) => (h.id === hub.id ? hub : h)) : [...s.hubs, hub],
    }));
    persistHubs();
    await secrets.set(tokenKey(hub.id), token);
    if (!store.getState().hubs.some((h) => h.id === hub.id)) {
      // Removed while the token was written: leave no token behind, and the active hub alone.
      await secrets.remove(tokenKey(hub.id));
      return { status: 'failed', problem: 'cancelled' };
    }
    activate(hub.id);
    if (replaces && replaces !== hub.id) await core.removeHub(replaces);
    return { status: 'signedIn', hub };
  };

  const setSystemStatus = async (
    systemId: string,
    status: 'paused' | 'pending',
  ): Promise<ActionResult> => {
    const hub = activeHub();
    if (!hub) return { ok: false, problem: 'noActiveHub' };
    if (hub.signInRequired) return { ok: false, problem: 'signInRequired' };
    if (hub.role === 'readonly') return { ok: false, problem: 'forbidden' };
    const result = await core.request({
      path: `/api/collections/systems/records/${encodeURIComponent(systemId)}`,
      method: 'PATCH',
      query: { fields: SYSTEM_FIELDS },
      body: { status },
    });
    if (!result.ok) return { ok: false, problem: result.problem };
    if (live && store.getState().activeHubId === hub.id) live.applySystem(result.data);
    return { ok: true };
  };

  const core: HubCore = {
    start() {
      if (started) return () => {};
      started = true;
      const unsubscribe = deps.appState.subscribe(onAppState);
      if (deps.appState.current() === 'active') onAppState('active');
      else if (activeHub() && !activeHub()!.signInRequired) {
        store.setState({ connection: 'background' });
      }
      return () => {
        unsubscribe();
        live?.persist();
        session?.dispose();
        session = null;
        started = false;
        foreground = false;
      };
    },

    checkAddress: (input) => checkAddress(transport, input),

    async signIn({ address, email, password, allowInsecure = false, replaces }) {
      const check = await checkAddress(transport, address);
      if (!check.ok) {
        const problem = check.problem === 'invalid' ? 'invalidAddress' : check.problem;
        return {
          status: 'failed',
          problem,
          ...(check.version ? { version: check.version } : {}),
        };
      }
      if (check.insecure && !allowInsecure) {
        // Never send a password in clear text, or fall back from https, unannounced.
        return { status: 'failed', problem: 'insecure', url: check.url };
      }
      const outcome = await auth.signInWithPassword(transport, check.url, email.trim(), password);
      return completeSignIn(check.url, outcome, replaces);
    },

    async submitCode(challenge, code) {
      const outcome = await auth.signInWithCode(transport, challenge, code);
      return completeSignIn(challenge.url, outcome, challenge.replaces);
    },

    resendCode: (challenge) => auth.resendCode(transport, challenge),

    switchHub(hubId) {
      const { hubs, activeHubId } = store.getState();
      if (hubId === activeHubId || !hubs.some((h) => h.id === hubId)) return;
      activate(hubId);
    },

    async removeHub(hubId) {
      const { hubs, activeHubId } = store.getState();
      if (!hubs.some((h) => h.id === hubId)) return;
      const wasActive = hubId === activeHubId;
      if (wasActive) closeSession('discard');
      clearHubData(storage, hubId);
      const remaining = hubs.filter((h) => h.id !== hubId);
      store.setState({ hubs: remaining });
      if (wasActive) activate(remaining[0]?.id ?? null);
      else persistHubs();
      await secrets.remove(tokenKey(hubId));
    },

    refresh() {
      session?.resume();
    },

    pauseSystem: (systemId) => setSystemStatus(systemId, 'paused'),
    resumeSystem: (systemId) => setSystemStatus(systemId, 'pending'),

    attach(feed) {
      feeds.add(feed);
      session?.attach(feed);
      return () => {
        feeds.delete(feed);
        session?.detach(feed);
      };
    },

    async request<T>(request: SessionRequest): Promise<RequestResult<T>> {
      if (!session) {
        return {
          ok: false,
          problem: activeHub()?.signInRequired ? 'signInRequired' : 'noActiveHub',
        };
      }
      return session.request<T>(request);
    },

    getState: () => store.getState(),
    storage,
    subscribe: (listener) => store.subscribe(listener),

    ...createHubHooks(store, deps.now),
  };
  return core;
}

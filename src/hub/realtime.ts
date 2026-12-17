/**
 * PocketBase realtime protocol over an event stream.
 *
 * The PocketBase SDK expects a browser EventSource: it sets `onerror` as a property
 * and reconnects on its own. react-native-sse only supports `addEventListener` and
 * re-polls silently, so the SDK would never see a dropped connection. This client
 * speaks the same protocol instead and leaves reconnecting to the session:
 *
 * 1. GET /api/realtime opens the stream; the first event is `PB_CONNECT` with the client id.
 * 2. POST /api/realtime `{ clientId, subscriptions }` with the auth token sets the topics.
 * 3. Each record change arrives as an event named exactly like its subscription key.
 *
 * React Native's networking has no read timeout on Android (OkHttp is built with 0),
 * so a half-open connection would hang forever. Two watchdogs guard against that.
 */
import type { EventStream, Transport } from './transport';

/** Long-lived streams keep their whole body in memory, so recycle them after this many bytes. */
export const STREAM_RECYCLE_BYTES = 2 * 1024 * 1024;
/** PB_CONNECT must arrive within this time, as the PocketBase SDK also expects. */
export const CONNECT_TIMEOUT_MS = 15_000;
/**
 * PocketBase closes a realtime connection after 5 minutes without messages. A stream
 * silent for longer than that is dead even if the socket never said so.
 */
export const SILENCE_LIMIT_MS = 5 * 60_000 + 30_000;

export interface RealtimeHandlers {
  onConnect(clientId: string): void;
  onEvent(subscriptionKey: string, data: unknown): void;
  /**
   * The stream stopped: `ended` when closed cleanly, recycled or silent too long,
   * `error` when it failed or PB_CONNECT never came.
   */
  onEnd(reason: 'ended' | 'error'): void;
}

/** Subscription key for a topic with query options, as the PocketBase SDK builds it. */
export function subscriptionKey(topic: string, query?: Record<string, string>): string {
  if (!query || Object.keys(query).length === 0) return topic;
  const options = encodeURIComponent(JSON.stringify({ query }));
  return `${topic}${topic.includes('?') ? '&' : '?'}options=${options}`;
}

export class RealtimeLink {
  clientId: string | null = null;
  private stream: EventStream | null;
  private bytes = 0;
  private closed = false;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private readonly handlers: RealtimeHandlers;

  constructor(transport: Transport, baseUrl: string, handlers: RealtimeHandlers) {
    this.handlers = handlers;
    this.arm(CONNECT_TIMEOUT_MS, 'error');
    this.stream = transport.openEvents(`${baseUrl}/api/realtime`, {
      onOpen: () => {},
      onEvent: (name, data, lastEventId) => {
        if (this.closed) return;
        this.bytes += data.length;
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(data);
        } catch {
          parsed = null;
        }
        if (name === 'PB_CONNECT') {
          const fromData = (parsed as { clientId?: unknown } | null)?.clientId;
          const clientId = typeof fromData === 'string' ? fromData : lastEventId;
          if (clientId) {
            this.clientId = clientId;
            this.arm(SILENCE_LIMIT_MS, 'ended');
            handlers.onConnect(clientId);
          }
          return;
        }
        if (!this.clientId) return;
        this.arm(SILENCE_LIMIT_MS, 'ended');
        handlers.onEvent(name, parsed);
        if (this.bytes > STREAM_RECYCLE_BYTES) this.end('ended');
      },
      onEnd: (reason) => this.end(reason),
    });
  }

  close(): void {
    this.closed = true;
    this.disarm();
    this.stream?.close();
    this.stream = null;
  }

  private end(reason: 'ended' | 'error'): void {
    if (this.closed) return;
    this.close();
    this.handlers.onEnd(reason);
  }

  private arm(ms: number, reason: 'ended' | 'error'): void {
    this.disarm();
    this.watchdog = setTimeout(() => this.end(reason), ms);
  }

  private disarm(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }
}

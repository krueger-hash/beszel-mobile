/** The production Transport: fetch for requests, react-native-sse for live updates. */
import RNEventSource from 'react-native-sse';

import {
  buildUrl,
  type EventStream,
  type EventStreamHandlers,
  type Transport,
  type TransportRequest,
  type TransportResponse,
} from './transport';

const REQUEST_TIMEOUT_MS = 15_000;

async function send(req: TransportRequest): Promise<TransportResponse> {
  if (req.signal?.aborted) return { kind: 'cancelled' };
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  req.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (req.token) headers.Authorization = req.token;
    let body: string | undefined;
    if (req.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(req.body);
    }
    const res = await fetch(buildUrl(req.baseUrl, req.path, req.query), {
      method: req.method ?? 'GET',
      headers,
      body,
      signal: controller.signal,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text === '' ? null : JSON.parse(text);
    } catch {
      data = null;
    }
    return { kind: 'response', status: res.status, data, text };
  } catch {
    return req.signal?.aborted ? { kind: 'cancelled' } : { kind: 'network' };
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);
  }
}

const BUILT_IN_EVENTS = new Set(['open', 'error', 'close']);

/**
 * react-native-sse with what the hub module needs:
 * - every named event reaches one handler, without registering names up front;
 * - no silent re-polling: a finished or failed stream is reported once, and the
 *   session decides when to reconnect (after fetching once).
 */
class HubEventSource extends RNEventSource<string> {
  private handlers: EventStreamHandlers | null = null;
  private finished = false;

  constructor(url: string, handlers: EventStreamHandlers) {
    // pollingInterval 0 turns off the library's own reconnecting.
    super(url, { pollingInterval: 0, timeoutBeforeConnection: 0 });
    this.handlers = handlers;
  }

  override dispatch(type: string, event: unknown): void {
    const handlers = this.handlers;
    if (!handlers || this.finished) return;
    if (type === 'open') {
      handlers.onOpen();
    } else if (type === 'error') {
      this.finish('error');
    } else if (!BUILT_IN_EVENTS.has(type)) {
      const e = event as { data?: string | null; lastEventId?: string | null };
      handlers.onEvent(type, e.data ?? '', e.lastEventId ?? null);
    }
  }

  /** Called by react-native-sse to schedule a connection; without `allowZero` the stream is done. */
  _pollAgain(time: number, allowZero: boolean): void {
    if (allowZero) {
      (
        RNEventSource.prototype as unknown as {
          _pollAgain(this: HubEventSource, t: number, z: boolean): void;
        }
      )._pollAgain.call(this, time, allowZero);
    } else {
      this.finish('ended');
    }
  }

  private finish(reason: 'ended' | 'error'): void {
    if (this.finished) return;
    this.finished = true;
    const handlers = this.handlers;
    super.close();
    handlers?.onEnd(reason);
  }

  override close(): void {
    this.finished = true;
    super.close();
  }
}

export const productionTransport: Transport = {
  send,
  openEvents(url: string, handlers: EventStreamHandlers): EventStream {
    const source = new HubEventSource(url, handlers);
    return { close: () => source.close() };
  },
};

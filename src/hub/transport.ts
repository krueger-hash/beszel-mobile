/**
 * The edge of the hub module: plain HTTP requests and server-sent event streams.
 * Production code implements it with fetch and react-native-sse; tests use a fake hub.
 */

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface TransportRequest {
  /** Hub address without a trailing slash, such as `https://beszel.example.com`. */
  baseUrl: string;
  /** Path starting with `/`. */
  path: string;
  method?: HttpMethod;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  /** Auth token, sent as the Authorization header. */
  token?: string;
  signal?: AbortSignal;
}

export type TransportResponse =
  | {
      kind: 'response';
      status: number;
      /** Parsed JSON body, or null when the body is not JSON. */
      data: unknown;
      /** Raw body text. */
      text: string;
    }
  | { kind: 'network' }
  | { kind: 'cancelled' };

export interface EventStreamHandlers {
  onOpen(): void;
  /** Any named event; `message` events are passed with the name `message`. */
  onEvent(name: string, data: string, lastEventId: string | null): void;
  /**
   * The stream stopped by itself: `ended` when the hub closed it cleanly,
   * `error` when the network failed or the hub answered with an error status.
   * Not called after `close()`.
   */
  onEnd(reason: 'ended' | 'error'): void;
}

export interface EventStream {
  close(): void;
}

export interface Transport {
  send(request: TransportRequest): Promise<TransportResponse>;
  openEvents(url: string, handlers: EventStreamHandlers): EventStream;
}

export function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | undefined>,
): string {
  let url = baseUrl + path;
  if (query) {
    const parts: string[] = [];
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
    if (parts.length > 0) url += (url.includes('?') ? '&' : '?') + parts.join('&');
  }
  return url;
}

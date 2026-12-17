/**
 * Just enough XMLHttpRequest for react-native-sse in Node: streams the response
 * body into `responseText` with LOADING updates, as React Native's XHR does.
 */
export class NodeXMLHttpRequest {
  static readonly UNSENT = 0;
  static readonly OPENED = 1;
  static readonly HEADERS_RECEIVED = 2;
  static readonly LOADING = 3;
  static readonly DONE = 4;

  readyState = 0;
  status = 0;
  responseText = '';
  timeout = 0;
  withCredentials = false;
  onreadystatechange: (() => void) | null = null;
  onerror: (() => void) | null = null;

  private method = 'GET';
  private url = '';
  private headers: Record<string, string> = {};
  private controller = new AbortController();

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
    this.setState(NodeXMLHttpRequest.OPENED);
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  send(body?: string): void {
    void this.run(body);
  }

  abort(): void {
    this.controller.abort();
  }

  private async run(body?: string): Promise<void> {
    try {
      const res = await fetch(this.url, {
        method: this.method,
        headers: this.headers,
        body,
        signal: this.controller.signal,
      });
      this.status = res.status;
      this.setState(NodeXMLHttpRequest.HEADERS_RECEIVED);
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        this.responseText += decoder.decode(value, { stream: true });
        this.setState(NodeXMLHttpRequest.LOADING);
      }
      this.setState(NodeXMLHttpRequest.DONE);
    } catch {
      if (this.controller.signal.aborted) return;
      this.status = 0;
      this.setState(NodeXMLHttpRequest.DONE);
      this.onerror?.();
    }
  }

  private setState(state: number): void {
    if (this.controller.signal.aborted) return;
    this.readyState = state;
    this.onreadystatechange?.();
  }
}

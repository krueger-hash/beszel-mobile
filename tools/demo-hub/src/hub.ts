// Talking to the local demo hub: config, REST helpers and docker compose.

import { join } from "node:path";

export const DEMO_EMAIL = "demo@example.com";
export const READONLY_EMAIL = "readonly@example.com";
export const PASSWORD = "demo-password";
export const ROOT = join(import.meta.dir, "..");
export const CONTAINER = "beszel-demo-hub";
export const VOLUME = "beszel-demo-data";

/** Only a hub on this machine. The demo agent and seeder never talk to anything else. */
export const HUB_URL = (() => {
  const raw = process.env.DEMO_HUB_URL ?? "http://localhost:8090";
  const url = new URL(raw);
  if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname)) {
    throw new Error(`DEMO_HUB_URL must point at this machine (localhost), got ${raw}`);
  }
  return url.origin;
})();

export const log = (...args: unknown[]) => console.log(`[demo-hub ${new Date().toISOString().slice(11, 19)}]`, ...args);

export class Api {
  constructor(public token = "") {}

  async req<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(HUB_URL + path, {
      method,
      headers: { "content-type": "application/json", ...(this.token ? { Authorization: this.token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  get = <T = any>(path: string) => this.req<T>("GET", path);
  post = <T = any>(path: string, body: unknown) => this.req<T>("POST", path, body);
  patch = <T = any>(path: string, body: unknown) => this.req<T>("PATCH", path, body);

  /** Every record of a collection (follows pages). */
  async all<T = any>(collection: string, query = ""): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; ; page++) {
      const res = await this.get<{ items: T[]; totalPages: number }>(
        `/api/collections/${collection}/records?perPage=500&page=${page}${query ? `&${query}` : ""}`,
      );
      out.push(...res.items);
      if (page >= res.totalPages) return out;
    }
  }

  static async login(collection: "users" | "_superusers", email: string, password = PASSWORD) {
    const api = new Api();
    const res = await api.post<{ token: string; record: any }>(`/api/collections/${collection}/auth-with-password`, {
      identity: email,
      password,
    });
    api.token = res.token;
    return { api, record: res.record };
  }
}

export const superuser = async () => (await Api.login("_superusers", DEMO_EMAIL)).api;

export async function waitForHealthy(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${HUB_URL}/api/health`);
      if (res.ok) return;
    } catch {}
    await Bun.sleep(500);
  }
  throw new Error(`hub at ${HUB_URL} did not become healthy`);
}

export async function sh(cmd: string[], opts: { quiet?: boolean; allowFail?: boolean } = {}) {
  const proc = Bun.spawn(cmd, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (!opts.quiet && out.trim()) console.log(out.trimEnd());
  if (code !== 0 && !opts.allowFail) throw new Error(`${cmd.join(" ")} failed (${code}): ${err.trim() || out.trim()}`);
  return { out, err, code };
}

export const compose = (...args: string[]) => sh(["docker", "compose", ...args], { quiet: true });

// Asserts over the public API that the demo hub looks the way the README promises.
// Exits non-zero on failure. Retries for CHECK_TIMEOUT seconds (default 150) so it
// can run right after `up` while statuses and alerts settle.

import { Api, DEMO_EMAIL, HUB_URL, READONLY_EMAIL, log } from "./hub.ts";
import { RECORD_TYPES, allSpecs } from "./seed.ts";
import { SYSTEMS } from "./scenario.ts";

type Result = { ok: boolean; name: string; detail?: string };

async function count(api: Api, collection: string, filter: string) {
  const res = await api.get<{ totalItems: number }>(
    `/api/collections/${collection}/records?perPage=1&filter=${encodeURIComponent(filter)}`,
  );
  return res.totalItems;
}

/** Subscribes to rt_metrics for a system and counts messages for a few seconds. */
async function realtimeMessages(api: Api, systemId: string, seconds: number) {
  const ctrl = new AbortController();
  const res = await fetch(`${HUB_URL}/api/realtime`, { signal: ctrl.signal });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let clientId = "";
  let messages = 0;
  let subscribed = false;
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  const until = Date.now() + 15_000;
  try {
    while (Date.now() < until) {
      pending ??= reader.read();
      const r = await Promise.race([pending, Bun.sleep(1000).then(() => null)]);
      if (!r) continue;
      pending = undefined;
      const { value, done } = r;
      if (done) break;
      if (value) buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const event = block.match(/^event:(.*)$/m)?.[1]?.trim();
        const data = block.match(/^data:(.*)$/m)?.[1]?.trim();
        if (event === "PB_CONNECT" && data) clientId = JSON.parse(data).clientId;
        else if (event?.startsWith("rt_metrics")) messages++; // the event name is the full topic, options included
      }
      if (clientId && !subscribed) {
        subscribed = true;
        const topic = `rt_metrics?options=${encodeURIComponent(JSON.stringify({ query: { system: systemId } }))}`;
        await api.post("/api/realtime", { clientId, subscriptions: [topic] });
        setTimeout(() => ctrl.abort(), seconds * 1000);
      }
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) throw err;
  } finally {
    ctrl.abort();
  }
  return messages;
}

// The hub rate-limits auth-with-password (429), so log in once and reuse the tokens.
let sessions: { demo: Awaited<ReturnType<typeof Api.login>>; ro: Awaited<ReturnType<typeof Api.login>> } | undefined;

async function runChecks(): Promise<Result[]> {
  sessions ??= { demo: await Api.login("users", DEMO_EMAIL), ro: await Api.login("users", READONLY_EMAIL) };
  const results: Result[] = [];
  const ok = (name: string, cond: boolean, detail?: string) => results.push({ ok: cond, name, detail });

  const { api, record: me } = sessions.demo;
  const specs = allSpecs(Number(process.env.FLEET ?? 0));
  const systems = await api.all("systems");
  const byName = new Map(systems.map((s) => [s.name, s]));

  // Status of every system
  for (const spec of specs) {
    const sys = byName.get(spec.name);
    const want = spec.status === "live" ? "up" : spec.status;
    ok(`system ${spec.name} is ${want}`, sys?.status === want, `got ${sys?.status ?? "missing"}`);
  }

  // History for every record type the charts use (fleet: first three only)
  const histSpecs = [...SYSTEMS, ...specs.filter((s) => s.name.startsWith("fleet-")).slice(0, 3)];
  for (const spec of histSpecs) {
    const sys = byName.get(spec.name);
    if (!sys) continue;
    for (const [type, , retention] of RECORD_TYPES) {
      if ((spec.historyEndsAgo ?? 0) >= retention) continue; // older than this tier keeps
      const n = await count(api, "system_stats", `system='${sys.id}' && type='${type}'`);
      ok(`system_stats ${spec.name} ${type}`, n > 0, `${n} rows`);
      if (spec.containers?.length) {
        const c = await count(api, "container_stats", `system='${sys.id}' && type='${type}'`);
        ok(`container_stats ${spec.name} ${type}`, c > 0, `${c} rows`);
      }
    }
  }
  const monitors = await api.all("network_monitors");
  ok("network monitors exist", monitors.length >= 4, `${monitors.length}`);
  for (const m of monitors) {
    for (const [type] of RECORD_TYPES) {
      const n = await count(api, "network_monitor_stats", `monitor='${m.id}' && type='${type}'`);
      ok(`network_monitor_stats ${m.target} ${type}`, n > 0, `${n} rows`);
    }
  }
  const https = monitors.find((m) => String(m.target).startsWith("https://"));
  ok("HTTPS monitor has certificate info", !!https?.certInfo?.expires, JSON.stringify(https?.certInfo ?? null));

  // Alerts
  const active = await api.all("alerts", `filter=${encodeURIComponent("triggered=true")}`);
  const names = active.map((a) => `${systems.find((s) => s.id === a.system)?.name}/${a.name}`).sort();
  ok("alert pi-garage/Status is active", names.includes("pi-garage/Status"), names.join(", "));
  ok("alert nas-01/Disk is active", names.includes("nas-01/Disk"), names.join(", "));
  ok("exactly two alerts are active", names.length === 2, names.join(", "));
  const resolved = await count(api, "alerts_history", "resolved != ''");
  ok("resolved alert history exists", resolved >= 5, `${resolved}`);
  const quiet = await api.all("quiet_hours");
  ok("daily quiet hours 23:00-07:00 (UTC)", quiet.some((q) => q.type === "daily" && q.start.includes("23:00") && q.end.includes("07:00")));
  ok("user record is the admin", me.role === "admin", me.role);

  // Read-only user sees everything
  const ro = sessions.ro;
  const roSystems = await ro.api.all("systems");
  ok("readonly user has role readonly", ro.record.role === "readonly", ro.record.role);
  ok("readonly user sees all systems", roSystems.length === systems.length, `${roSystems.length}/${systems.length}`);

  // Detail endpoints
  const id = (name: string) => byName.get(name)?.id ?? "missing";
  const pveContainers = await api.all("containers", `filter=${encodeURIComponent(`system='${id("pve-main")}'`)}`);
  ok("pve-main reports 14 containers", pveContainers.length === 14, `${pveContainers.length}`);
  const unhealthy = pveContainers.find((c) => c.health === 3);
  ok("pve-main has an unhealthy container", !!unhealthy);
  const c0 = pveContainers.find((c) => c.name === "jellyfin") ?? pveContainers[0];
  if (c0) {
    const logs = await api.get(`/api/beszel/containers/logs?system=${id("pve-main")}&container=${c0.id}`).catch((e) => ({ err: e.message }));
    ok("GET /api/beszel/containers/logs", typeof logs.logs === "string" && logs.logs.length > 100, logs.err);
    const info = await api.get(`/api/beszel/containers/info?system=${id("pve-main")}&container=${c0.id}`).catch((e) => ({ err: e.message }));
    ok("GET /api/beszel/containers/info", typeof info.info === "string" && JSON.parse(info.info).Name === `/${c0.name}`, info.err);
  }
  const services = await api.all("systemd_services", `filter=${encodeURIComponent(`system='${id("web-fra-1")}'`)}`);
  ok("web-fra-1 has one failed service", services.filter((s) => s.state === 2).length === 1, `${services.length} services`);
  const sdInfo = await api.get(`/api/beszel/systemd/info?system=${id("web-fra-1")}&service=nginx`).catch((e) => ({ err: e.message }));
  ok("GET /api/beszel/systemd/info", sdInfo.details?.ActiveState === "active", sdInfo.err);
  const sdLogs = await api.get(`/api/beszel/systemd/logs?system=${id("web-fra-1")}&service=backup-sync`).catch((e) => ({ err: e.message }));
  ok("GET /api/beszel/systemd/logs", typeof sdLogs.logs === "string" && sdLogs.logs.includes("Failed"), sdLogs.err);
  const pu = await api.get(`/api/beszel/package-updates?system=${id("web-fra-1")}`).catch((e) => ({ err: e.message }));
  ok("GET /api/beszel/package-updates", Array.isArray(pu.packages) && pu.packages.length === 6, pu.err);
  const smart = await api.all("smart_devices", `filter=${encodeURIComponent(`system='${id("nas-01")}'`)}`);
  ok("nas-01 SMART devices with one failing", smart.length === 5 && smart.filter((d) => d.state === "FAILED").length === 1, `${smart.length} devices`);
  const pools = await api.all("zfs_pools", `filter=${encodeURIComponent(`system='${id("nas-01")}'`)}`);
  ok("nas-01 ZFS pools with one DEGRADED", pools.length === 2 && pools.filter((p) => p.health === "DEGRADED").length === 1, pools.map((p) => `${p.name}:${p.health}`).join(","));
  ok("nas-01 ZFS pool details fetched", pools.some((p) => Array.isArray(p.vdevs) && p.vdevs.length > 0));
  const nas = byName.get("nas-01");
  ok("nas-01 disk above 90 %", (nas?.info?.dp ?? 0) > 90, `${nas?.info?.dp}`);
  const pve = byName.get("pve-main");
  ok("pve-main reports GPU and temperature", pve?.info?.g !== undefined && (pve?.info?.dt ?? 0) > 0);
  const details = await count(api, "system_details", `system='${id("pi-garage")}'`);
  ok("pi-garage keeps its system details", details === 1);

  // 1 second realtime mode
  const rt = await realtimeMessages(api, id("db-primary"), 5);
  ok("realtime rt_metrics delivers about one message per second", rt >= 3, `${rt} messages in 5 s`);

  return results;
}

const timeout = Number(process.env.CHECK_TIMEOUT ?? 150) * 1000;
const started = Date.now();
let results: Result[] = [];
while (true) {
  try {
    results = await runChecks();
  } catch (err) {
    results = [{ ok: false, name: "check run", detail: (err as Error).message }];
  }
  const failed = results.filter((r) => !r.ok);
  if (!failed.length || Date.now() - started > timeout) break;
  log(`${failed.length} checks not passing yet (${failed.map((f) => (f.detail ? `${f.name}: ${f.detail}` : f.name)).slice(0, 3).join("; ")}), retrying`);
  await Bun.sleep(10_000);
}
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail && !r.ok ? `  (${r.detail})` : ""}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);

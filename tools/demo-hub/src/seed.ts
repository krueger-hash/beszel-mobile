// Seeds an empty demo hub: users, systems, monitors, alerts, quiet hours through the
// REST API, then 30 days of history written straight into SQLite while the hub is
// stopped (PocketBase ignores `created` on API writes, so history can't go through it).

import { Database } from "bun:sqlite";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONTAINER, DEMO_EMAIL, PASSWORD, READONLY_EMAIL, ROOT, compose, log, sh, superuser, waitForHealthy } from "./hub.ts";
import { hexId } from "./noise.ts";
import {
  AGENT_VERSION,
  SYSTEMS,
  containerStatsJson,
  containerSamples,
  fleetSpec,
  probeWindow,
  sample,
  serviceSamples,
  statsJson,
  type SystemSpec,
} from "./scenario.ts";

const MIN = 60;
const HOUR = 3600;
const DAY = 86400;

/** Record types the charts use: [type, step seconds, retention seconds] (internal/records). */
export const RECORD_TYPES: [string, number, number][] = [
  ["1m", MIN, HOUR],
  ["10m", 10 * MIN, 12 * HOUR],
  ["20m", 20 * MIN, DAY],
  ["120m", 120 * MIN, 7 * DAY],
  ["480m", 480 * MIN, 30 * DAY],
];

export const tokenFor = (name: string) => `demo-${hexId(`token/${name}`, 32)}`;

export function allSpecs(fleet = Number(process.env.FLEET ?? 0)): SystemSpec[] {
  const extra = Array.from({ length: Math.max(0, fleet) }, (_, i) => fleetSpec(`fleet-${String(i + 1).padStart(3, "0")}`));
  return [...SYSTEMS, ...extra];
}

const pbDate = (sec: number) => new Date(sec * 1000).toISOString().replace("T", " ");
const ALPHA = "abcdefghijklmnopqrstuvwxyz0123456789";
const randomId = (len: number) => {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => ALPHA[b % ALPHA.length]).join("");
};

export async function isSeeded(): Promise<boolean> {
  const api = await superuser();
  const res = await api.get<{ totalItems: number }>("/api/collections/systems/records?perPage=1");
  return res.totalItems > 0;
}

export async function seed() {
  await compose("up", "-d");
  await waitForHealthy();
  if (await isSeeded()) {
    log("hub already has systems; skipping seed (if an earlier seed was interrupted, run `bun run reset`)");
    return false;
  }
  const specs = allSpecs();
  const T0 = Math.floor(Date.now() / 1000);
  log(`seeding ${specs.length} systems`);

  // ---- API phase -----------------------------------------------------------
  const su = await superuser();
  // PocketBase emails a "new login" alert per device; the demo has no mail server.
  await su.patch("/api/collections/users", { authAlert: { enabled: false } });
  const users = await su.all("users");
  const demo = users.find((u) => u.email === DEMO_EMAIL);
  if (!demo) throw new Error(`user ${DEMO_EMAIL} missing; was the volume created with USER_EMAIL set?`);
  const readonly =
    users.find((u) => u.email === READONLY_EMAIL) ??
    (await su.post("/api/collections/users/records", {
      email: READONLY_EMAIL,
      password: PASSWORD,
      passwordConfirm: PASSWORD,
      role: "readonly",
      verified: true,
      name: "Read-only demo",
    }));
  await su.patch(`/api/collections/users/records/${demo.id}`, { name: "Demo admin" });

  const systemIds = new Map<string, string>();
  for (const spec of specs) {
    const rec = await su.post("/api/collections/systems/records", {
      name: spec.name,
      host: spec.ip,
      port: "45876",
      users: [demo.id, readonly.id],
    });
    systemIds.set(spec.name, rec.id);
    await su.post("/api/collections/fingerprints/records", { system: rec.id, token: tokenFor(spec.name) });
  }

  const monitorIds: { spec: SystemSpec; id: string; m: NonNullable<SystemSpec["monitors"]>[number] }[] = [];
  for (const spec of specs) {
    for (const m of spec.monitors ?? []) {
      const rec = await su.post("/api/collections/network_monitors/records", {
        system: systemIds.get(spec.name),
        target: m.target,
        protocol: m.protocol,
        port: m.port ?? 0,
        server: m.server ?? "",
        interval: m.interval,
        enabled: true,
      });
      monitorIds.push({ spec, id: rec.id, m });
    }
  }

  const alertIds = new Map<string, string>();
  const addAlert = async (system: string, name: string, value: number, min: number) => {
    const rec = await su.post("/api/collections/alerts/records", { user: demo.id, system: systemIds.get(system), name, value, min });
    alertIds.set(`${system}/${name}`, rec.id);
  };
  await addAlert("pi-garage", "Status", 0, 1); // becomes active: the agent is gone
  await addAlert("nas-01", "Disk", 90, 1); // becomes active: root disk above 90 %
  await addAlert("db-primary", "CPU", 90, 10);
  await addAlert("pve-main", "Temperature", 85, 5);
  await addAlert("game-01", "Memory", 95, 10);
  await addAlert("web-fra-1", "Status", 0, 5);

  // Notification settings. The hub forces the user's email in on create, so clear it
  // afterwards: the demo has no mail server and must not try to send anywhere.
  for (const user of [demo, readonly]) {
    const rec = await su.post("/api/collections/user_settings/records", { user: user.id, settings: { chartTime: "1h" } });
    await su.patch(`/api/collections/user_settings/records/${rec.id}`, { settings: { chartTime: "1h", emails: [], webhooks: [] } });
  }

  // Daily quiet hours 23:00-07:00. The hub compares only the UTC clock time.
  await su.post("/api/collections/quiet_hours/records", {
    user: demo.id,
    type: "daily",
    start: "2026-01-01 23:00:00.000Z",
    end: "2026-01-02 07:00:00.000Z",
  });

  // ---- SQLite phase --------------------------------------------------------
  log("stopping hub to write history");
  await compose("stop", "hub");
  const tmp = join(ROOT, ".tmp", String(T0));
  mkdirSync(tmp, { recursive: true });
  for (const f of ["data.db", "data.db-wal", "data.db-shm"]) {
    await sh(["docker", "cp", `${CONTAINER}:/beszel_data/${f}`, join(tmp, f)], { quiet: true, allowFail: f !== "data.db" });
  }
  const db = new Database(join(tmp, "data.db"));
  db.exec("PRAGMA busy_timeout = 5000");
  const statements: ReturnType<Database["prepare"]>[] = [];
  const prepare = (sql: string) => {
    const st = db.prepare(sql);
    statements.push(st);
    return st;
  };

  const insStats = (table: string) =>
    prepare(`INSERT INTO ${table} (id, system, stats, type, created, updated) VALUES (?, ?, ?, ?, ?, ?)`);
  const sysStats = insStats("system_stats");
  const ctrStats = insStats("container_stats");
  const monStats = prepare(
    "INSERT INTO network_monitor_stats (id, system, monitor, type, created, res_min, res_max, total_count, success_count, res_sum) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  let rows = 0;

  db.transaction(() => {
    for (const spec of specs) {
      const systemId = systemIds.get(spec.name)!;
      const end = T0 - (spec.historyEndsAgo ?? 0);
      for (const [type, step, retention] of RECORD_TYPES) {
        for (let t = Math.floor(end / step) * step; t > T0 - retention; t -= step) {
          const created = pbDate(t + 0.2);
          const mid = t - step / 2;
          const s = sample(spec, type === "1m" ? t : mid, T0);
          if (type !== "1m") {
            // average CPU over the bucket and keep its peak, like the hub's rollup
            const n = Math.min(step / MIN, 24);
            const cpus = Array.from({ length: n }, (_, i) => sample(spec, t - step + ((i + 0.5) * step) / n, T0).cpu);
            s.cpu = Math.round((cpus.reduce((a, b) => a + b, 0) / n) * 100) / 100;
            const json = statsJson(s, true, spec, t);
            json.cpum = Math.max(...cpus, s.cpu);
            sysStats.run(randomId(15), systemId, JSON.stringify(json), type, created, created);
          } else {
            sysStats.run(randomId(15), systemId, JSON.stringify(statsJson(s, false, spec, t)), type, created, created);
          }
          rows++;
          if (spec.containers?.length) {
            ctrStats.run(randomId(15), systemId, JSON.stringify(containerStatsJson(containerSamples(spec, type === "1m" ? t : mid, T0))), type, created, created);
            rows++;
          }
        }
      }
    }

    for (const { spec, id, m } of monitorIds) {
      const systemId = systemIds.get(spec.name)!;
      for (const [type, step, retention] of RECORD_TYPES) {
        for (let t = Math.floor(T0 / step) * step; t > T0 - retention; t -= step) {
          const w = probeWindow(spec, m, t - step, t);
          if (!w.total) continue;
          monStats.run(randomId(10), systemId, id, type, t * 1000, w.min, w.max, w.total, w.success, w.sum);
          rows++;
        }
      }
    }

    // Last known state of every system, so lists look right before the agent reports.
    const setSystem = prepare("UPDATE systems SET status = ?, info = ? WHERE id = ?");
    const details = prepare(
      "INSERT OR REPLACE INTO system_details (id, system, hostname, kernel, cores, threads, sockets, cpu, os, os_name, arch, memory, podman, updated) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?, 0, ?)",
    );
    for (const spec of specs) {
      const id = systemIds.get(spec.name)!;
      const end = T0 - (spec.historyEndsAgo ?? 0);
      if (spec.status === "paused") {
        setSystem.run("paused", JSON.stringify({ v: AGENT_VERSION }), id);
      } else {
        // pi-garage is written as up; the hub notices the missing agent and marks it down itself
        setSystem.run("up", JSON.stringify(infoJson(spec, end, T0)), id);
      }
      details.run(id, id, spec.hostname, spec.kernel, spec.cores, spec.threads, spec.cpuModel, spec.os, spec.arch, spec.memGiB * 1024 ** 3, pbDate(end));
    }

    // Resolved alert history.
    const hist = prepare(
      "INSERT INTO alerts_history (id, user, system, alert_id, name, value, created, resolved) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const spikeStart = Math.floor(T0 / DAY) * DAY - DAY + 14 * HOUR + 20 * MIN;
    const past: [string, string, number, number, number][] = [
      ["db-primary", "CPU", 90, spikeStart + 10 * MIN, spikeStart + 46 * MIN],
      ["pve-main", "Temperature", 85, T0 - 6 * DAY - 3 * HOUR, T0 - 6 * DAY - 2 * HOUR - 35 * MIN],
      ["game-01", "Memory", 95, T0 - 12 * DAY - 5 * HOUR, T0 - 12 * DAY - 4 * HOUR],
      ["pi-garage", "Status", 0, T0 - 9 * DAY - 7 * HOUR, T0 - 9 * DAY - 6 * HOUR - 46 * MIN],
      ["web-fra-1", "Status", 0, T0 - 3 * DAY - 2 * HOUR, T0 - 3 * DAY - 2 * HOUR + 4 * MIN],
    ];
    for (const [system, name, value, from, to] of past) {
      hist.run(randomId(15), demo.id, systemIds.get(system)!, alertIds.get(`${system}/${name}`)!, name, value, pbDate(from), pbDate(to));
    }
  })();

  // Leave a single-file database behind and overwrite the stale WAL in the volume.
  for (const st of statements) st.finalize();
  db.exec("PRAGMA journal_mode = DELETE");
  db.close(true);
  writeFileSync(join(tmp, "empty"), "");
  await sh(["docker", "cp", join(tmp, "data.db"), `${CONTAINER}:/beszel_data/data.db`], { quiet: true });
  await sh(["docker", "cp", join(tmp, "empty"), `${CONTAINER}:/beszel_data/data.db-wal`], { quiet: true });
  await sh(["docker", "cp", join(tmp, "empty"), `${CONTAINER}:/beszel_data/data.db-shm`], { quiet: true });
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {
    // Windows may hold the file a moment longer; .tmp is gitignored and cleared next time
  }

  await compose("start", "hub");
  await waitForHealthy();
  log(`seeded ${rows} history rows; hub is back up at http://localhost:8090`);
  return true;
}

/** systems.info JSON as the hub writes it. */
function infoJson(spec: SystemSpec, t: number, now: number) {
  const s = sample(spec, t, now);
  const services = serviceSamples(spec, t);
  const out: Record<string, unknown> = {
    t: spec.threads,
    u: s.uptime,
    cpu: s.cpu,
    mp: s.memPct,
    dp: s.diskPct,
    v: AGENT_VERSION,
    bb: s.bandwidth[0] + s.bandwidth[1],
    la: s.loadAvg,
    ct: 2,
  };
  if (s.gpu) out.g = s.gpu.usage;
  if (s.dashboardTemp) out.dt = s.dashboardTemp;
  if (s.extraFs) out.efs = Object.fromEntries(Object.entries(s.extraFs).map(([k, f]) => [k, Math.round((f.used / f.total) * 10000) / 100]));
  if (services.length) {
    out.sv = [services.length, services.filter((x) => x.state === 2).length];
    out.jl = true;
  }
  if (spec.updates) out.pu = [spec.updates.packages.length, spec.updates.packages.filter((p) => p[3]).length];
  return out;
}

if (import.meta.main) await seed();

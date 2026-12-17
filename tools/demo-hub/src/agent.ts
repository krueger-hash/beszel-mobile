// Fake Beszel agent: one WebSocket per demo system, answering the hub's CBOR
// requests with generated data. It does not verify the hub's signature.

import { decode, encode, intMap } from "./cbor.ts";
import { HUB_URL, log, superuser } from "./hub.ts";
import {
  AGENT_VERSION,
  containerId,
  containerInfo,
  containerLogs,
  containerSamples,
  fingerprintFor,
  monitorSpecFor,
  packageUpdates,
  probeWindow,
  sample,
  serviceDetails,
  serviceLogs,
  serviceSamples,
  smartData,
  specFor,
  zfsDetail,
  type MonitorSpec,
  type SystemSpec,
} from "./scenario.ts";

/** Systems whose agent is gone on purpose. */
export const OFFLINE = new Set(["pi-garage"]);

// Actions, in the order of internal/common/common-ws.go (v0.21.2)
const A = {
  GetData: 0,
  CheckFingerprint: 1,
  GetContainerLogs: 2,
  GetContainerInfo: 3,
  GetSmartData: 4,
  GetSystemdInfo: 5,
  GetZfsData: 6,
  SyncNetworkMonitors: 7,
  GetPackageUpdates: 8,
  GetSystemdLogs: 9,
} as const;

const DAY = 86400;
type M = Map<unknown, any>;

interface MonitorConfig {
  id: string;
  target: string;
  protocol: string;
  interval: number;
}

class FakeAgent {
  ws?: WebSocket;
  stopped = false;
  monitors = new Map<string, MonitorConfig>();
  requests = 0;

  constructor(
    readonly spec: SystemSpec,
    readonly token: string,
  ) {}

  connect() {
    if (this.stopped) return;
    const url = HUB_URL.replace(/^http/, "ws") + "/api/beszel/agent-connect";
    // Bun accepts headers on the WebSocket client.
    const ws = new WebSocket(url, {
      headers: { "X-Token": this.token, "X-Beszel": AGENT_VERSION, "User-Agent": `Beszel-Agent/${AGENT_VERSION} (demo)` },
    } as any);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      try {
        this.handle(decode(new Uint8Array(ev.data)) as M);
      } catch (err) {
        log(`${this.spec.name}: bad message`, err);
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = undefined;
      if (!this.stopped) setTimeout(() => this.connect(), 5000);
    };
    ws.onerror = () => {};
  }

  stop() {
    this.stopped = true;
    this.ws?.close();
  }

  private reply(id: unknown, payload: unknown) {
    this.ws?.send(encode(intMap({ 0: id, 7: payload })));
  }

  private fail(id: unknown, message: string) {
    this.ws?.send(encode(intMap({ 0: id, 3: message })));
  }

  private handle(req: M) {
    const action = req.get(0) as number;
    const data = req.get(1) as M | undefined;
    const id = req.get(2);
    const now = Date.now() / 1000;
    this.requests++;
    const spec = this.spec;
    switch (action) {
      case A.CheckFingerprint: {
        const needInfo = data?.get(1) === true;
        const fp = intMap({ 0: fingerprintFor(spec.name), 1: needInfo ? spec.hostname : undefined, 3: needInfo ? spec.name : undefined });
        this.ws?.send(encode(intMap({ 0: id, 2: fp })));
        if (!this.announced) {
          this.announced = true;
          log(`${spec.name}: connected`);
        }
        return;
      }
      case A.GetData:
        return this.reply(id, this.combinedData(now, data?.get(1) === true));
      case A.GetContainerLogs:
      case A.GetContainerInfo: {
        const wanted = String(data?.get(0) ?? "");
        const c = (spec.containers ?? []).find((c) => wanted && containerId(spec, c).startsWith(wanted));
        if (!c) return this.fail(id, `container ${wanted} not found`);
        return this.reply(id, action === A.GetContainerLogs ? containerLogs(spec, c, now) : containerInfo(spec, c, now));
      }
      case A.GetSmartData: {
        const devices = new Map<string, unknown>();
        for (const [key, d] of Object.entries(smartData(spec)) as [string, any][]) {
          devices.set(
            key,
            intMap({
              1: d.model,
              2: d.serial,
              3: d.firmware,
              4: d.capacity,
              5: d.status,
              6: d.diskName,
              7: d.diskType,
              8: d.temp,
              9: d.attrs.map((a: any) => intMap({ 0: a.id, 1: a.name, 2: a.v, 3: a.w, 4: a.t, 5: a.raw, 6: a.rs, 7: a.wf })),
            }),
          );
        }
        return this.reply(id, intMap({ 0: devices, 1: true }));
      }
      case A.GetSystemdInfo:
      case A.GetSystemdLogs: {
        const name = String(data?.get(0) ?? "");
        const s = spec.services?.find((s) => s.name === name || `${s.name}.service` === name);
        if (!s) return this.fail(id, `service ${name} not found`);
        return this.reply(id, action === A.GetSystemdInfo ? serviceDetails(spec, s, now) : serviceLogs(spec, s, now));
      }
      case A.GetZfsData:
        if (!spec.zfs) return this.reply(id, { complete: true, completeBackends: ["zfs"] });
        return this.reply(id, { pools: zfsDetail(spec, now), complete: true, completeBackends: ["zfs"] });
      case A.GetPackageUpdates: {
        const u = packageUpdates(spec, now);
        return this.reply(
          id,
          intMap({ 0: u.manager, 1: u.checkedAt, 2: u.securityKnown, 3: u.packages.map((p) => intMap({ 0: p.name, 1: p.current, 2: p.available, 3: p.security || undefined })) }),
        );
      }
      case A.SyncNetworkMonitors: {
        const syncAction = (data?.get(0) as number) ?? 0;
        const toConfig = (m: M): MonitorConfig => ({ id: m.get(0), target: m.get(1), protocol: m.get(2), interval: m.get(4) ?? 60 });
        if (syncAction === 0) {
          this.monitors.clear();
          for (const c of (data?.get(2) as M[]) ?? []) {
            const cfg = toConfig(c);
            this.monitors.set(cfg.id, cfg);
          }
        } else if (syncAction === 1 && data?.get(1)) {
          const cfg = toConfig(data.get(1));
          this.monitors.set(cfg.id, cfg);
        } else if (syncAction === 2 && data?.get(1)) {
          this.monitors.delete(data.get(1).get(0));
        }
        const runNow = data?.get(3) === true && syncAction === 1 && data?.get(1);
        if (runNow) return this.reply(id, intMap({ 0: this.monitorResult(toConfig(data!.get(1)), now) }));
        return this.reply(id, intMap({}));
      }
      default:
        return this.fail(id, `unknown action: ${action}`);
    }
  }

  private announced = false;

  private monitorSpec(cfg: MonitorConfig): MonitorSpec {
    return { ...monitorSpecFor(this.spec, cfg.target, cfg.protocol), interval: cfg.interval || 60 };
  }

  private monitorResult(cfg: MonitorConfig, now: number) {
    const m = this.monitorSpec(cfg);
    const last = Math.floor(now / m.interval) * m.interval;
    const w = probeWindow(this.spec, m, last - 60 + 1, last + 1);
    const h = probeWindow(this.spec, m, last - 3600 + 1, last + 1);
    const lossPct = (x: { total: number; success: number }) => (x.total ? ((x.total - x.success) / x.total) * 100 : 0);
    let cert: Map<number, unknown> | undefined;
    if (m.protocol === "http" && cfg.target.startsWith("https://")) {
      const days = m.certDays ?? 60;
      cert = intMap({ 0: (Math.floor(now / DAY) + days) * DAY * 1000 + 13 * 3600 * 1000, 1: "Demo Issuing CA R3" });
    }
    return intMap({
      0: w.avg,
      1: h.avg,
      2: w.min,
      3: h.min,
      4: w.max,
      5: h.max,
      6: lossPct(w) || undefined,
      7: lossPct(h) || undefined,
      8: last * 1000,
      9: Math.floor(now / m.interval),
      10: w.total,
      11: w.success,
      12: w.sum,
      13: cert,
    });
  }

  private combinedData(now: number, includeDetails: boolean) {
    const spec = this.spec;
    const s = sample(spec, now, now);
    const gib = 1024 ** 3;
    const gb = (b: number) => Math.round((b / gib) * 100) / 100;

    const stats = intMap({
      0: s.cpu,
      2: gb(s.memBytes[0]),
      3: gb(s.memBytes[1]),
      4: s.memPct,
      5: gb(s.memBytes[2]),
      6: s.memBytes[3] ? gb(s.memBytes[3]) : undefined,
      7: s.swapBytes[0] ? gb(s.swapBytes[0]) : undefined,
      8: s.swapBytes[0] ? gb(s.swapBytes[1]) : undefined,
      9: s.diskTotalGiB,
      10: s.diskUsedGiB,
      11: s.diskPct,
      20: s.temps,
      21: s.extraFs ? Object.fromEntries(Object.entries(s.extraFs).map(([k, f]) => [k, intMap({ 0: f.total, 1: f.used, 6: f.rb, 7: f.wb })])) : undefined,
      22: s.gpu ? { "0": intMap({ 0: s.gpu.name, 1: s.gpu.memUsed, 2: s.gpu.memTotal, 3: s.gpu.usage, 4: s.gpu.power }) } : undefined,
      26: s.bandwidth,
      28: s.loadAvg,
      31: s.netIfaces,
      32: s.diskIO,
      33: s.cpuBreakdown,
      34: new Uint8Array(s.cpuCores),
      35: s.diskIoStats,
      36: s.fans,
      39: s.zfs ? Object.fromEntries(Object.entries(s.zfs).map(([k, p]) => [k, intMap({ 0: p.total, 1: p.used, 2: p.rb, 3: p.wb, 4: p.health })])) : undefined,
      41: s.memBytes,
      42: s.swapBytes[0] ? s.swapBytes : undefined,
    });

    const services = serviceSamples(spec, now);
    const updates = spec.updates ? packageUpdates(spec, now) : undefined;
    const info = intMap({
      3: spec.threads,
      5: s.uptime,
      6: s.cpu,
      7: s.memPct,
      8: s.diskPct,
      10: AGENT_VERSION,
      12: s.gpu?.usage,
      13: s.dashboardTemp,
      18: s.bandwidth[0] + s.bandwidth[1],
      19: s.loadAvg,
      20: 2, // WebSocket
      21: s.extraFs ? Object.fromEntries(Object.entries(s.extraFs).map(([k, f]) => [k, Math.round((f.used / f.total) * 10000) / 100])) : undefined,
      22: services.length ? [services.length, services.filter((x) => x.state === 2).length] : undefined,
      25: updates ? [updates.packages.length, updates.packages.filter((p) => p.security).length] : undefined,
      27: services.length ? true : undefined,
    });

    const containers = containerSamples(spec, now, now).map((c) =>
      intMap({ 0: c.name, 1: c.cpu, 2: c.memMB, 9: c.bandwidth, 5: c.health, 6: c.status, 7: c.id.slice(0, 12), 8: c.image, 10: c.ports, 11: c.updateAvailable || undefined }),
    );

    let monitors: Map<string, unknown> | undefined;
    if (this.monitors.size) {
      monitors = new Map();
      for (const cfg of this.monitors.values()) monitors.set(cfg.id, this.monitorResult(cfg, now));
    }

    return intMap({
      0: stats,
      1: info,
      2: containers,
      3: services.length ? services.map((x) => intMap({ 0: x.name, 1: x.state, 2: x.cpu, 3: x.mem, 4: x.memPeak, 5: x.sub, 6: x.cpuPeak })) : undefined,
      4: includeDetails
        ? intMap({
            0: spec.hostname,
            1: spec.kernel,
            2: spec.cores,
            3: spec.threads,
            4: spec.cpuModel,
            5: 0,
            6: spec.os,
            7: spec.arch,
            9: spec.memGiB * gib,
            12: 1,
          })
        : undefined,
      5: services.length ? true : undefined,
      6: monitors,
    });
  }
}

/** Connects one fake agent per system the hub knows, except the ones meant to be down. */
export async function runAgents(opts: { once?: boolean } = {}) {
  const agents = new Map<string, FakeAgent>();
  const scan = async () => {
    const api = await superuser();
    const fps = await api.all("fingerprints", "expand=system");
    for (const fp of fps) {
      const name: string | undefined = fp.expand?.system?.name;
      if (!name || OFFLINE.has(name) || agents.has(fp.token)) continue;
      const agent = new FakeAgent(specFor(name), fp.token);
      agents.set(fp.token, agent);
      agent.connect();
    }
  };
  await scan();
  log(`fake agent running for ${agents.size} systems (hub ${HUB_URL}); Ctrl+C to stop`);
  if (opts.once) return agents;
  setInterval(() => scan().catch((err) => log("rescan failed:", err.message)), 30_000);
  const shutdown = () => {
    for (const a of agents.values()) a.stop();
    log("fake agent stopped");
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  return agents;
}

if (import.meta.main) await runAgents();

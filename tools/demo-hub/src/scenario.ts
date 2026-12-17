// The demo systems and the numbers they report. Every value is a function of the
// system, the metric and the time, so history and live data line up.

import { clamp, diurnal, drift, hash32, hexId, rand01, round2, smooth } from "./noise.ts";

export const AGENT_VERSION = "0.21.2";
const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

export type Status = "live" | "down" | "paused";

export interface ContainerSpec {
  name: string;
  image: string;
  ports?: string;
  cpu: number; // average % of host
  memMB: number;
  netKBs: number; // average KB/s
  health?: "none" | "starting" | "healthy" | "unhealthy";
  updateAvailable?: boolean;
}

export interface ServiceSpec {
  name: string;
  description: string;
  failed?: boolean;
  cpu: number;
  memMB: number;
  exitedOk?: boolean; // oneshot service that ran and exited
}

export interface MonitorSpec {
  target: string;
  protocol: "icmp" | "tcp" | "http" | "dns";
  port?: number;
  server?: string;
  interval: number;
  resMs: number;
  lossPct?: number;
  certDays?: number;
}

export interface SmartSpec {
  name: string;
  model: string;
  type: "sat" | "nvme";
  capacityTB: number;
  failing?: boolean;
  hours: number;
  temp: number;
}

export interface ZfsSpec {
  name: string;
  totalTiB: number;
  usedPct: number;
  health: "ONLINE" | "DEGRADED";
  vdevs: { name: string; state: string; read?: number; write?: number; cksum?: number }[];
}

export interface SystemSpec {
  name: string;
  status: Status;
  /** Seconds before seeding when the history stops (down or paused systems). */
  historyEndsAgo?: number;
  hostname: string;
  ip: string;
  os: string;
  kernel: string;
  arch: string;
  cpuModel: string;
  cores: number;
  threads: number;
  memGiB: number;
  swapGiB: number;
  diskGiB: number;
  cpu: number; // average CPU %
  cpuSwing: number;
  memPct: number;
  diskPct: number;
  netMBs: number; // average MB/s
  diskMBs: number;
  temps?: Record<string, number>;
  fans?: Record<string, number>;
  gpu?: { name: string; memMB: number; powerW: number; usage: number };
  extraFs?: Record<string, { totalGiB: number; usedPct: number }>;
  zfs?: ZfsSpec[];
  smart?: SmartSpec[];
  containers?: ContainerSpec[];
  services?: ServiceSpec[];
  monitors?: MonitorSpec[];
  updates?: { manager: string; packages: [string, string, string, boolean?][] };
  /** Extra adjustment of CPU % at time t. */
  cpuBoost?: (t: number, now: number) => number;
  /** Override root disk % at time t. */
  diskAt?: (t: number, now: number) => number;
}

const HOUR = 3600;
const DAY = 86400;

const DEBIAN = "Debian GNU/Linux 12 (bookworm)";
const UBUNTU = "Ubuntu 24.04.1 LTS";

export const SYSTEMS: SystemSpec[] = [
  {
    name: "pve-main",
    status: "live",
    hostname: "pve-main",
    ip: "10.0.10.2",
    os: DEBIAN,
    kernel: "6.8.12-4-pve",
    arch: "x86_64",
    cpuModel: "AMD Ryzen 9 7950X 16-Core Processor",
    cores: 16,
    threads: 32,
    memGiB: 128,
    swapGiB: 8,
    diskGiB: 94,
    cpu: 18,
    cpuSwing: 12,
    memPct: 63,
    diskPct: 41,
    netMBs: 6,
    diskMBs: 18,
    temps: { k10temp_tctl: 54, nvme_composite: 41, nvme_composite_1: 39, amdgpu_edge: 44, nct6799_systin: 33 },
    fans: { nct6799_fan1: 980, nct6799_fan2: 1240 },
    gpu: { name: "NVIDIA GeForce RTX 3060", memMB: 12288, powerW: 38, usage: 14 },
    extraFs: { "local-zfs": { totalGiB: 1780, usedPct: 58 }, "vm-images": { totalGiB: 3600, usedPct: 34 } },
    smart: [
      { name: "/dev/nvme0", model: "Samsung SSD 990 PRO 2TB", type: "nvme", capacityTB: 2, hours: 9120, temp: 41 },
      { name: "/dev/nvme1", model: "WD_BLACK SN850X 4000GB", type: "nvme", capacityTB: 4, hours: 5210, temp: 39 },
    ],
    containers: [
      { name: "jellyfin", image: "jellyfin/jellyfin:10.10.3", ports: "8096", cpu: 3.2, memMB: 1450, netKBs: 2400, health: "healthy" },
      { name: "immich-server", image: "ghcr.io/immich-app/immich-server:v1.122.3", ports: "2283", cpu: 1.4, memMB: 980, netKBs: 210, health: "healthy", updateAvailable: true },
      { name: "immich-machine-learning", image: "ghcr.io/immich-app/immich-machine-learning:v1.122.3", cpu: 2.1, memMB: 2200, netKBs: 5, health: "healthy" },
      { name: "immich-postgres", image: "tensorchord/pgvecto-rs:pg14-v0.2.0", cpu: 0.6, memMB: 410, netKBs: 30 },
      { name: "immich-redis", image: "redis:7.4-alpine", cpu: 0.2, memMB: 18, netKBs: 12, health: "healthy" },
      { name: "nextcloud", image: "nextcloud:30-apache", ports: "8080", cpu: 0.9, memMB: 620, netKBs: 90, health: "unhealthy" },
      { name: "nextcloud-db", image: "mariadb:11.4", cpu: 0.4, memMB: 300, netKBs: 25 },
      { name: "home-assistant", image: "ghcr.io/home-assistant/home-assistant:2024.12", ports: "8123", cpu: 1.1, memMB: 740, netKBs: 40 },
      { name: "grafana", image: "grafana/grafana:11.4.0", ports: "3000", cpu: 0.3, memMB: 160, netKBs: 15 },
      { name: "prometheus", image: "prom/prometheus:v3.0.1", ports: "9090", cpu: 0.8, memMB: 890, netKBs: 60 },
      { name: "traefik", image: "traefik:v3.2", ports: "80, 443", cpu: 0.3, memMB: 85, netKBs: 2900 },
      { name: "vaultwarden", image: "vaultwarden/server:1.32.7", cpu: 0.05, memMB: 42, netKBs: 3, health: "healthy" },
      { name: "gitea", image: "gitea/gitea:1.22", ports: "3001, 2222", cpu: 0.2, memMB: 190, netKBs: 8 },
      { name: "uptime-kuma", image: "louislam/uptime-kuma:1.23.16", ports: "3002", cpu: 0.4, memMB: 120, netKBs: 20, health: "healthy" },
    ],
    updates: {
      manager: "apt",
      packages: [
        ["pve-manager", "8.3.1", "8.3.2"],
        ["proxmox-kernel-6.8", "6.8.12-4", "6.8.12-5", true],
        ["libssl3", "3.0.15-1~deb12u1", "3.0.15-1~deb12u2", true],
        ["zfsutils-linux", "2.2.6-pve1", "2.2.7-pve1"],
      ],
    },
  },
  {
    name: "nas-01",
    status: "live",
    hostname: "nas-01",
    ip: "10.0.10.5",
    os: DEBIAN,
    kernel: "6.1.0-28-amd64",
    arch: "x86_64",
    cpuModel: "Intel(R) Core(TM) i3-N305",
    cores: 8,
    threads: 8,
    memGiB: 32,
    swapGiB: 4,
    diskGiB: 58,
    cpu: 7,
    cpuSwing: 5,
    memPct: 78,
    diskPct: 91.3,
    netMBs: 11,
    diskMBs: 42,
    temps: { coretemp_package_id_0: 47, drivetemp_sda: 38, drivetemp_sdb: 39, drivetemp_sdc: 44, drivetemp_sdd: 37 },
    zfs: [
      {
        name: "tank",
        totalTiB: 43.6,
        usedPct: 71,
        health: "DEGRADED",
        vdevs: [
          { name: "raidz2-0", state: "DEGRADED" },
          { name: "sda", state: "ONLINE" },
          { name: "sdb", state: "ONLINE" },
          { name: "sdc", state: "FAULTED", read: 14, write: 0, cksum: 112 },
          { name: "sdd", state: "ONLINE" },
        ],
      },
      { name: "fastpool", totalTiB: 1.8, usedPct: 44, health: "ONLINE", vdevs: [{ name: "mirror-0", state: "ONLINE" }, { name: "nvme0n1", state: "ONLINE" }, { name: "nvme1n1", state: "ONLINE" }] },
    ],
    smart: [
      { name: "/dev/sda", model: "WDC WD140EFGX-68B0GN0", type: "sat", capacityTB: 14, hours: 21877, temp: 38 },
      { name: "/dev/sdb", model: "WDC WD140EFGX-68B0GN0", type: "sat", capacityTB: 14, hours: 21880, temp: 39 },
      { name: "/dev/sdc", model: "ST14000NM001G-2KJ103", type: "sat", capacityTB: 14, hours: 38412, temp: 44, failing: true },
      { name: "/dev/sdd", model: "WDC WD140EFGX-68B0GN0", type: "sat", capacityTB: 14, hours: 12003, temp: 37 },
      { name: "/dev/nvme0", model: "Samsung SSD 980 1TB", type: "nvme", capacityTB: 1, hours: 15500, temp: 43 },
    ],
    containers: [
      { name: "samba", image: "dperson/samba:latest", ports: "445", cpu: 0.6, memMB: 75, netKBs: 6200 },
      { name: "syncthing", image: "syncthing/syncthing:1.28", ports: "8384", cpu: 0.9, memMB: 140, netKBs: 800, health: "healthy" },
      { name: "restic-rest-server", image: "restic/rest-server:0.13.0", ports: "8000", cpu: 0.3, memMB: 50, netKBs: 1500 },
    ],
    // Root disk filled up over the last month and stays above 90 %.
    diskAt: (t, now) => {
      const today = Math.floor(now / DAY) * DAY;
      return 91.3 + 0.25 * smooth("nas-01:disk", t, 6 * HOUR) - Math.max(0, today - t) * (5.5 / (30 * DAY));
    },
    updates: { manager: "apt", packages: [["samba", "2:4.17.12+dfsg-0+deb12u1", "2:4.17.12+dfsg-0+deb12u2", true]] },
  },
  {
    name: "db-primary",
    status: "live",
    hostname: "db-primary",
    ip: "10.0.20.11",
    os: UBUNTU,
    kernel: "6.8.0-51-generic",
    arch: "x86_64",
    cpuModel: "Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz",
    cores: 8,
    threads: 16,
    memGiB: 64,
    swapGiB: 4,
    diskGiB: 492,
    cpu: 22,
    cpuSwing: 10,
    memPct: 71,
    diskPct: 62,
    netMBs: 4,
    diskMBs: 35,
    temps: { coretemp_package_id_0: 52 },
    smart: [{ name: "/dev/nvme0", model: "INTEL SSDPF2KX038T1", type: "nvme", capacityTB: 3.84, hours: 18010, temp: 36 }],
    containers: [
      { name: "postgres", image: "postgres:16.6", ports: "5432", cpu: 14, memMB: 18400, netKBs: 2800, health: "healthy" },
      { name: "pgbouncer", image: "edoburu/pgbouncer:1.23.1", ports: "6432", cpu: 1.2, memMB: 30, netKBs: 2700 },
      { name: "redis", image: "redis:7.4", ports: "6379", cpu: 0.9, memMB: 2100, netKBs: 600, health: "healthy" },
      { name: "postgres-exporter", image: "quay.io/prometheuscommunity/postgres-exporter:v0.16.0", cpu: 0.1, memMB: 25, netKBs: 4 },
      { name: "pgbackrest", image: "woblerr/pgbackrest:2.54.1", cpu: 0.3, memMB: 60, netKBs: 90 },
    ],
    // A runaway query pinned the CPU yesterday afternoon; small nightly vacuum bumps.
    cpuBoost: (t, now) => {
      const day = Math.floor(t / DAY);
      const sec = t - day * DAY;
      let boost = 0;
      if (sec > 2 * HOUR && sec < 2 * HOUR + 25 * 60) boost += 18; // nightly vacuum
      // the spike: yesterday 14:20-15:05 UTC, always in the past
      const spikeStart = Math.floor(now / DAY) * DAY - DAY + 14 * HOUR + 20 * 60;
      if (t >= spikeStart && t < spikeStart + 45 * 60) boost += 72;
      return boost;
    },
    updates: { manager: "apt", packages: [["postgresql-common", "257build1", "257build1.1"], ["openssh-server", "1:9.6p1-3ubuntu13.5", "1:9.6p1-3ubuntu13.7", true]] },
  },
  {
    name: "web-fra-1",
    status: "live",
    hostname: "web-fra-1",
    ip: "203.0.113.21",
    os: DEBIAN,
    kernel: "6.1.0-28-cloud-amd64",
    arch: "x86_64",
    cpuModel: "AMD EPYC-Milan Processor",
    cores: 4,
    threads: 4,
    memGiB: 8,
    swapGiB: 1,
    diskGiB: 154,
    cpu: 14,
    cpuSwing: 9,
    memPct: 58,
    diskPct: 37,
    netMBs: 2.5,
    diskMBs: 3,
    services: [
      { name: "nginx", description: "A high performance web server and a reverse proxy server", cpu: 1.8, memMB: 48 },
      { name: "php8.2-fpm", description: "The PHP 8.2 FastCGI Process Manager", cpu: 6.5, memMB: 420 },
      { name: "shop-worker", description: "Shop background job worker", cpu: 2.2, memMB: 310 },
      { name: "fail2ban", description: "Fail2Ban Service", cpu: 0.2, memMB: 36 },
      { name: "ssh", description: "OpenBSD Secure Shell server", cpu: 0.01, memMB: 6 },
      { name: "cron", description: "Regular background program processing daemon", cpu: 0.01, memMB: 2 },
      { name: "backup-sync", description: "Nightly offsite backup sync", cpu: 0, memMB: 0, failed: true },
      { name: "systemd-journald", description: "Journal Service", cpu: 0.1, memMB: 22 },
      { name: "unattended-upgrades", description: "Unattended Upgrades Shutdown", cpu: 0, memMB: 0, exitedOk: true },
    ],
    monitors: [
      { target: "https://shop.example.com", protocol: "http", interval: 60, resMs: 185, certDays: 23 },
      { target: "1.1.1.1", protocol: "icmp", interval: 30, resMs: 4.2, lossPct: 0.4 },
      { target: "db-primary.internal", protocol: "tcp", port: 5432, interval: 60, resMs: 0.9 },
      { target: "example.com", protocol: "dns", server: "9.9.9.9", interval: 120, resMs: 12 },
    ],
    updates: {
      manager: "apt",
      packages: [
        ["nginx", "1.22.1-9", "1.22.1-9+deb12u1", true],
        ["php8.2-fpm", "8.2.24-1~deb12u1", "8.2.26-1~deb12u1", true],
        ["curl", "7.88.1-10+deb12u7", "7.88.1-10+deb12u8", true],
        ["tzdata", "2024a-0+deb12u1", "2024b-0+deb12u1"],
        ["vim", "2:9.0.1378-2", "2:9.0.1378-2+deb12u1"],
        ["base-files", "12.4+deb12u7", "12.4+deb12u8"],
      ],
    },
  },
  {
    name: "game-01",
    status: "live",
    hostname: "game-01",
    ip: "198.51.100.40",
    os: UBUNTU,
    kernel: "6.8.0-49-generic",
    arch: "x86_64",
    cpuModel: "AMD Ryzen 7 7700 8-Core Processor",
    cores: 8,
    threads: 16,
    memGiB: 64,
    swapGiB: 8,
    diskGiB: 915,
    cpu: 31,
    cpuSwing: 20,
    memPct: 74,
    diskPct: 48,
    netMBs: 3.5,
    diskMBs: 6,
    temps: { k10temp_tctl: 66, nvme_composite: 45 },
    containers: [
      { name: "minecraft-survival", image: "itzg/minecraft-server:java21", ports: "25565", cpu: 11, memMB: 9800, netKBs: 900, health: "healthy" },
      { name: "minecraft-creative", image: "itzg/minecraft-server:java21", ports: "25566", cpu: 4, memMB: 6100, netKBs: 120, health: "healthy" },
      { name: "valheim", image: "lloesche/valheim-server:latest", ports: "2456-2458", cpu: 9, memMB: 4300, netKBs: 700, updateAvailable: true },
      { name: "factorio", image: "factoriotools/factorio:stable", ports: "34197", cpu: 3, memMB: 1900, netKBs: 150 },
    ],
    updates: { manager: "apt", packages: [["linux-image-generic", "6.8.0-49.49", "6.8.0-51.52", true]] },
  },
  {
    name: "mail-relay",
    status: "live",
    hostname: "mail-relay",
    ip: "198.51.100.25",
    os: DEBIAN,
    kernel: "6.1.0-28-cloud-amd64",
    arch: "x86_64",
    cpuModel: "Intel Xeon Processor (Icelake)",
    cores: 1,
    threads: 2,
    memGiB: 2,
    swapGiB: 2,
    diskGiB: 38,
    cpu: 4,
    cpuSwing: 3,
    memPct: 81,
    diskPct: 52,
    netMBs: 0.08,
    diskMBs: 0.2,
    services: [
      { name: "postfix@-", description: "Postfix Mail Transport Agent (instance -)", cpu: 0.4, memMB: 28 },
      { name: "opendkim", description: "OpenDKIM Milter", cpu: 0.1, memMB: 12 },
      { name: "rspamd", description: "rapid spam filtering system", cpu: 1.6, memMB: 210 },
      { name: "ssh", description: "OpenBSD Secure Shell server", cpu: 0.01, memMB: 5 },
    ],
    updates: { manager: "apt", packages: [] },
  },
  {
    name: "pi-garage",
    status: "down",
    historyEndsAgo: 2 * HOUR + 17 * 60,
    hostname: "pi-garage",
    ip: "10.0.30.8",
    os: DEBIAN,
    kernel: "6.6.51+rpt-rpi-v8",
    arch: "aarch64",
    cpuModel: "Cortex-A72",
    cores: 4,
    threads: 4,
    memGiB: 4,
    swapGiB: 0.5,
    diskGiB: 29,
    cpu: 9,
    cpuSwing: 6,
    memPct: 41,
    diskPct: 33,
    netMBs: 0.05,
    diskMBs: 0.1,
    temps: { cpu_thermal: 52 },
  },
  {
    name: "backup-vps",
    status: "paused",
    historyEndsAgo: 2 * DAY + 5 * HOUR,
    hostname: "backup-vps",
    ip: "192.0.2.77",
    os: DEBIAN,
    kernel: "6.1.0-27-cloud-amd64",
    arch: "x86_64",
    cpuModel: "Intel Xeon Processor (Skylake, IBRS)",
    cores: 2,
    threads: 2,
    memGiB: 4,
    swapGiB: 1,
    diskGiB: 1960,
    cpu: 3,
    cpuSwing: 4,
    memPct: 35,
    diskPct: 67,
    netMBs: 0.6,
    diskMBs: 2,
  },
];

/** A simple system for FLEET performance testing. */
export function fleetSpec(name: string): SystemSpec {
  const r = (k: string) => rand01(`${name}:${k}`);
  const cores = [2, 4, 8, 16][Math.floor(r("cores") * 4)];
  const containerCount = Math.floor(r("containers") * 4);
  return {
    name,
    status: "live",
    hostname: name,
    ip: `10.${100 + Math.floor(r("ip1") * 50)}.${Math.floor(r("ip2") * 250)}.${2 + Math.floor(r("ip3") * 250)}`,
    os: r("os") > 0.5 ? DEBIAN : UBUNTU,
    kernel: "6.1.0-28-amd64",
    arch: "x86_64",
    cpuModel: "AMD EPYC 7763 64-Core Processor",
    cores,
    threads: cores,
    memGiB: cores * 2,
    swapGiB: 1,
    diskGiB: 80 + Math.floor(r("disk") * 400),
    cpu: 3 + r("cpu") * 40,
    cpuSwing: 3 + r("swing") * 10,
    memPct: 25 + r("mem") * 55,
    diskPct: 15 + r("dp") * 65,
    netMBs: 0.1 + r("net") * 5,
    diskMBs: 0.1 + r("dio") * 10,
    containers: Array.from({ length: containerCount }, (_, i) => ({
      name: ["app", "worker", "cache"][i] ?? `svc${i}`,
      image: ["ghcr.io/example/app:1.4.2", "ghcr.io/example/worker:1.4.2", "redis:7.4-alpine"][i] ?? "busybox:1.37",
      cpu: 0.5 + r(`c${i}`) * 5,
      memMB: 40 + r(`m${i}`) * 600,
      netKBs: 5 + r(`n${i}`) * 300,
    })),
  };
}

export function specFor(name: string): SystemSpec {
  return SYSTEMS.find((s) => s.name === name) ?? fleetSpec(name);
}

// ---------------------------------------------------------------------------
// Sampling

export interface Sample {
  cpu: number;
  cpuBreakdown: number[];
  cpuCores: number[];
  loadAvg: [number, number, number];
  memBytes: [number, number, number, number]; // total, used, buff/cache, zfs arc
  swapBytes: [number, number];
  memPct: number;
  diskTotalGiB: number;
  diskUsedGiB: number;
  diskPct: number;
  diskIO: [number, number];
  diskIoStats: number[];
  bandwidth: [number, number];
  netIfaces: Record<string, [number, number, number, number]>;
  temps?: Record<string, number>;
  dashboardTemp?: number;
  fans?: Record<string, number>;
  gpu?: { name: string; usage: number; memUsed: number; memTotal: number; power: number };
  extraFs?: Record<string, { total: number; used: number; rb: number; wb: number }>;
  zfs?: Record<string, { total: number; used: number; rb: number; wb: number; health: string }>;
  uptime: number;
}

/** Boot time: a few days before the current week started, stable for the process. */
export function bootTime(spec: SystemSpec, now: number): number {
  const week = Math.floor(now / (7 * DAY)) * 7 * DAY;
  return week - Math.floor(2 + rand01(`${spec.name}:boot`) * 20) * DAY - Math.floor(rand01(`${spec.name}:boot2`) * DAY);
}

export function sample(spec: SystemSpec, t: number, now = t): Sample {
  const k = (m: string) => `${spec.name}:${m}`;
  const load = diurnal(t, 14 + rand01(k("peak")) * 6);

  let cpu = spec.cpu + spec.cpuSwing * (0.45 * load + drift(k("cpu"), t));
  if (spec.cpuBoost) cpu += spec.cpuBoost(t, now);
  cpu = round2(clamp(cpu, 0.3, 99.5));

  const iowait = clamp((spec.diskMBs / 50) * (1.5 + drift(k("iow"), t)), 0, 15);
  const steal = spec.name.startsWith("web") || spec.name.startsWith("mail") ? clamp(0.6 + drift(k("steal"), t), 0, 5) : 0;
  const sys = cpu * 0.28;
  const user = Math.max(0, cpu - sys - iowait - steal);
  const cpuBreakdown = [user, sys, iowait, steal, Math.max(0, 100 - cpu)].map(round2);
  const cpuCores = Array.from({ length: spec.threads }, (_, i) =>
    Math.round(clamp(cpu * (0.6 + 0.8 * rand01(k(`core${i}`), Math.floor(t / 7))), 0, 100)),
  );
  const la1 = round2(Math.max(0.01, (cpu / 100) * spec.threads * (1 + 0.15 * smooth(k("la"), t, 60))));
  const la5 = round2(Math.max(0.01, (cpu / 100) * spec.threads * (1 + 0.08 * smooth(k("la"), t, 300))));
  const la15 = round2(Math.max(0.01, (cpu / 100) * spec.threads * (1 + 0.04 * smooth(k("la"), t, 900))));

  const memTotal = spec.memGiB * GiB;
  const memPct = clamp(spec.memPct + 4 * drift(k("mem"), t) + 2 * load, 5, 98);
  const memUsed = (memTotal * memPct) / 100;
  const arc = spec.zfs ? memTotal * 0.12 : 0;
  const cache = Math.max(0, (memTotal - memUsed - arc) * (0.55 + 0.1 * smooth(k("cache"), t, 3600)));
  const swapTotal = spec.swapGiB * GiB;
  const swapUsed = swapTotal * clamp(0.08 + 0.05 * smooth(k("swap"), t, 6 * HOUR) + (memPct > 75 ? 0.2 : 0), 0, 1);

  const diskPct = spec.diskAt ? spec.diskAt(t, now) : clamp(spec.diskPct + 0.4 * smooth(k("disk"), t, DAY), 1, 99);
  const diskUsed = (spec.diskGiB * diskPct) / 100;

  const dioScale = spec.diskMBs * MiB * (1 + 0.4 * load);
  const diskIO: [number, number] = [
    Math.round(Math.max(0, dioScale * 0.4 * (1 + drift(k("dr"), t)))),
    Math.round(Math.max(0, dioScale * 0.6 * (1 + drift(k("dw"), t)))),
  ];
  const util = clamp((spec.diskMBs / 2) * (1 + drift(k("util"), t)), 0.1, 95);
  const diskIoStats = [util * 0.35, util * 0.65, util, 0.4 + Math.abs(drift(k("raw"), t)), 1.2 + Math.abs(drift(k("waw"), t)), util * 0.8].map(round2);

  const netScale = spec.netMBs * MiB * (1 + 0.6 * load);
  const sent = Math.round(Math.max(0, netScale * 0.45 * (1 + drift(k("ns"), t))));
  const recv = Math.round(Math.max(0, netScale * 0.55 * (1 + drift(k("nr"), t))));
  const boot = bootTime(spec, now);
  const uptime = Math.max(60, Math.floor(t - boot));
  const iface = spec.arch === "aarch64" ? "eth0" : spec.name.includes("-fra-") || spec.name === "mail-relay" ? "ens3" : "enp5s0";
  const netIfaces: Sample["netIfaces"] = {
    [iface]: [sent, recv, Math.round(netScale * 0.45 * uptime), Math.round(netScale * 0.55 * uptime)],
  };

  let temps: Sample["temps"];
  let dashboardTemp: number | undefined;
  if (spec.temps) {
    temps = {};
    for (const [name, base] of Object.entries(spec.temps)) {
      temps[name] = round2(base + (cpu - spec.cpu) * 0.35 + 2 * drift(k(`temp-${name}`), t));
    }
    dashboardTemp = Object.values(temps)[0];
  }

  let fans: Sample["fans"];
  if (spec.fans) {
    fans = {};
    for (const [name, rpm] of Object.entries(spec.fans)) fans[name] = Math.round(rpm * (1 + 0.1 * drift(k(name), t) + (cpu - spec.cpu) / 200));
  }

  let gpu: Sample["gpu"];
  if (spec.gpu) {
    // a transcode now and then
    const transcode = smooth(k("transcode"), t, 1800) > 0.45 ? 38 : 0;
    const usage = round2(clamp(spec.gpu.usage + transcode + 8 * drift(k("gpu"), t), 0, 100));
    gpu = {
      name: spec.gpu.name,
      usage,
      memUsed: round2(1800 + usage * 40 + 200 * drift(k("gpumem"), t)),
      memTotal: spec.gpu.memMB,
      power: round2(spec.gpu.powerW + usage * 1.1),
    };
    if (temps) temps.nvidia_gpu = round2(38 + usage * 0.35);
  }

  let extraFs: Sample["extraFs"];
  if (spec.extraFs) {
    extraFs = {};
    for (const [name, fs] of Object.entries(spec.extraFs)) {
      extraFs[name] = {
        total: fs.totalGiB,
        used: round2((fs.totalGiB * (fs.usedPct + 0.3 * smooth(k(`efs-${name}`), t, DAY))) / 100),
        rb: Math.round(Math.max(0, diskIO[0] * 0.5 * (1 + drift(k(`efsr-${name}`), t)))),
        wb: Math.round(Math.max(0, diskIO[1] * 0.5 * (1 + drift(k(`efsw-${name}`), t)))),
      };
    }
  }

  let zfs: Sample["zfs"];
  if (spec.zfs) {
    zfs = {};
    for (const pool of spec.zfs) {
      zfs[pool.name] = {
        total: round2(pool.totalTiB * 1024),
        used: round2((pool.totalTiB * 1024 * (pool.usedPct + 0.2 * smooth(k(`zfs-${pool.name}`), t, DAY))) / 100),
        rb: Math.round(Math.max(0, diskIO[0] * 1.5 * (1 + drift(k(`zr-${pool.name}`), t)))),
        wb: Math.round(Math.max(0, diskIO[1] * 1.2 * (1 + drift(k(`zw-${pool.name}`), t)))),
        health: pool.health,
      };
    }
  }

  return {
    cpu,
    cpuBreakdown,
    cpuCores,
    loadAvg: [la1, la5, la15],
    memBytes: [memTotal, Math.round(memUsed), Math.round(cache), Math.round(arc)],
    swapBytes: [Math.round(swapTotal), Math.round(swapUsed)],
    memPct: round2(memPct),
    diskTotalGiB: spec.diskGiB,
    diskUsedGiB: round2(diskUsed),
    diskPct: round2(diskPct),
    diskIO,
    diskIoStats,
    bandwidth: [sent, recv],
    netIfaces,
    temps,
    dashboardTemp,
    fans,
    gpu,
    extraFs,
    zfs,
    uptime,
  };
}

/** system_stats.stats JSON, as the hub stores it. `withMax` adds the max fields of rolled-up records. */
export function statsJson(s: Sample, withMax: boolean, spec: SystemSpec, t: number) {
  const gb = (b: number) => round2(b / GiB);
  const out: Record<string, unknown> = {
    cpu: s.cpu,
    m: gb(s.memBytes[0]),
    mu: gb(s.memBytes[1]),
    mp: s.memPct,
    mb: gb(s.memBytes[2]),
    d: s.diskTotalGiB,
    du: s.diskUsedGiB,
    dp: s.diskPct,
    b: s.bandwidth,
    la: s.loadAvg,
    ni: s.netIfaces,
    dio: s.diskIO,
    cpub: s.cpuBreakdown,
    cpus: s.cpuCores,
    dios: s.diskIoStats,
    mem: s.memBytes,
  };
  if (s.memBytes[3]) out.mz = gb(s.memBytes[3]);
  if (s.swapBytes[0]) {
    out.s = gb(s.swapBytes[0]);
    out.su = gb(s.swapBytes[1]);
    out.swap = s.swapBytes;
  }
  if (s.temps) out.t = s.temps;
  if (s.fans) out.f = s.fans;
  if (s.gpu) out.g = { [s.gpu.name.includes("NVIDIA") ? "0" : "card0"]: { n: s.gpu.name, mu: s.gpu.memUsed, mt: s.gpu.memTotal, u: s.gpu.usage, p: s.gpu.power } };
  if (s.extraFs) {
    const efs: Record<string, unknown> = {};
    for (const [name, fs] of Object.entries(s.extraFs)) {
      efs[name] = withMax ? { d: fs.total, du: fs.used, rb: fs.rb, wb: fs.wb, rbm: Math.round(fs.rb * 2.1), wbm: Math.round(fs.wb * 2.4) } : { d: fs.total, du: fs.used, rb: fs.rb, wb: fs.wb };
    }
    out.efs = efs;
  }
  if (s.zfs) {
    const z: Record<string, unknown> = {};
    for (const [name, p] of Object.entries(s.zfs)) z[name] = { d: p.total, du: p.used, rb: p.rb, wb: p.wb, h: p.health };
    out.z = z;
  }
  if (withMax) {
    const peak = 1.15 + 0.5 * rand01(`${spec.name}:peak`, Math.floor(t / 60));
    out.cpum = round2(Math.min(100, s.cpu * peak));
    out.mm = round2((s.memBytes[1] * 1.03) / GiB);
    out.memm = Math.round(s.memBytes[1] * 1.03);
    out.bm = [Math.round(s.bandwidth[0] * peak * 1.8), Math.round(s.bandwidth[1] * peak * 1.8)];
    out.diom = [Math.round(s.diskIO[0] * peak * 2), Math.round(s.diskIO[1] * peak * 2)];
    out.diosm = s.diskIoStats.map((v) => round2(Math.min(100, v * peak)));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Containers

export interface ContainerSample {
  id: string;
  name: string;
  image: string;
  ports: string;
  cpu: number;
  memMB: number;
  bandwidth: [number, number];
  health: number; // 0 none, 1 starting, 2 healthy, 3 unhealthy
  status: string;
  updateAvailable: boolean;
}

const HEALTH = { none: 0, starting: 1, healthy: 2, unhealthy: 3 } as const;

export function containerId(spec: SystemSpec, c: ContainerSpec) {
  return hexId(`${spec.name}/${c.name}`, 64);
}

export function containerSamples(spec: SystemSpec, t: number, now = t): ContainerSample[] {
  const boot = bootTime(spec, now);
  return (spec.containers ?? []).map((c) => {
    const k = `${spec.name}/${c.name}`;
    const load = diurnal(t, 18);
    const cpu = round2(clamp(c.cpu * (1 + 0.3 * load + 0.6 * drift(`${k}:cpu`, t)) + (spec.cpuBoost ? spec.cpuBoost(t, now) * (c.cpu / spec.cpu) : 0), 0, 100));
    const mem = round2(Math.max(1, c.memMB * (1 + 0.08 * drift(`${k}:mem`, t))));
    const net = c.netKBs * 1024 * (1 + 0.5 * load);
    const started = boot + 600 + Math.floor(rand01(`${k}:start`) * 4 * DAY);
    const upFor = humanDuration(now - Math.min(started, now - 3600));
    const health = c.health ?? "none";
    const status = `Up ${upFor}${health === "none" ? "" : ` (${health})`}`;
    return {
      id: containerId(spec, c),
      name: c.name,
      image: c.image,
      ports: c.ports ?? "",
      cpu,
      memMB: mem,
      bandwidth: [Math.round(Math.max(0, net * 0.5 * (1 + drift(`${k}:ns`, t)))), Math.round(Math.max(0, net * 0.5 * (1 + drift(`${k}:nr`, t))))],
      health: HEALTH[health],
      status,
      updateAvailable: !!c.updateAvailable,
    };
  });
}

export function humanDuration(sec: number): string {
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))} minutes`;
  if (sec < 2 * DAY) return `${Math.round(sec / 3600)} hours`;
  if (sec < 14 * DAY) return `${Math.round(sec / DAY)} days`;
  return `${Math.round(sec / (7 * DAY))} weeks`;
}

/** container_stats.stats JSON. */
export function containerStatsJson(list: ContainerSample[]) {
  return list.map((c) => ({ n: c.name, c: c.cpu, m: c.memMB, b: c.bandwidth, ...(c.updateAvailable ? { u: true } : {}) }));
}

// ---------------------------------------------------------------------------
// Systemd

export interface ServiceSample {
  name: string;
  state: number; // 0 active, 1 inactive, 2 failed
  sub: number; // 0 dead, 1 running, 2 exited, 3 failed
  cpu: number;
  cpuPeak: number;
  mem: number;
  memPeak: number;
}

export function serviceSamples(spec: SystemSpec, t: number): ServiceSample[] {
  return (spec.services ?? []).map((s) => {
    const k = `${spec.name}/svc/${s.name}`;
    if (s.failed) return { name: s.name, state: 2, sub: 3, cpu: 0, cpuPeak: 0, mem: 0, memPeak: 0 };
    if (s.exitedOk) return { name: s.name, state: 0, sub: 2, cpu: 0, cpuPeak: 0, mem: 0, memPeak: 0 };
    const cpu = round2(Math.max(0, s.cpu * (1 + 0.5 * drift(`${k}:cpu`, t))));
    const mem = Math.round(s.memMB * MiB * (1 + 0.05 * drift(`${k}:mem`, t)));
    return { name: s.name, state: 0, sub: 1, cpu, cpuPeak: round2(s.cpu * 3.2), mem, memPeak: Math.round(s.memMB * MiB * 1.4) };
  });
}

// ---------------------------------------------------------------------------
// Network monitors

export function monitorSpecFor(spec: SystemSpec, target: string, protocol: string): MonitorSpec {
  const known = spec.monitors?.find((m) => m.target === target && m.protocol === protocol);
  if (known) return known;
  return { target, protocol: protocol as MonitorSpec["protocol"], interval: 60, resMs: 5 + (hash32(target) % 120) };
}

/** Response time in microseconds for one probe. */
export function probeUs(spec: SystemSpec, m: MonitorSpec, t: number): number {
  const k = `${spec.name}/mon/${m.target}`;
  const base = m.resMs * 1000 * (1 + 0.25 * diurnal(t, 19) * (m.protocol === "http" ? 1 : 0.2));
  return Math.max(50, Math.round(base * (1 + 0.35 * drift(k, t) + 0.25 * Math.abs(smooth(k, t, m.interval)))));
}

export function probeOk(spec: SystemSpec, m: MonitorSpec, t: number): boolean {
  const loss = m.lossPct ?? 0.05;
  return rand01(`${spec.name}/mon/${m.target}/loss`, Math.floor(t / m.interval)) * 100 >= loss;
}

/** Aggregate of the probes in [from, to). */
export function probeWindow(spec: SystemSpec, m: MonitorSpec, from: number, to: number) {
  let total = 0;
  let success = 0;
  let sum = 0;
  let min = Infinity;
  let max = 0;
  for (let p = Math.ceil(from / m.interval) * m.interval; p < to; p += m.interval) {
    total++;
    if (!probeOk(spec, m, p)) continue;
    const us = probeUs(spec, m, p);
    success++;
    sum += us;
    min = Math.min(min, us);
    max = Math.max(max, us);
  }
  return { total, success, sum, min: success ? min : 0, max, avg: success ? Math.round(sum / success) : 0 };
}

// ---------------------------------------------------------------------------
// Detail payloads

export function smartData(spec: SystemSpec) {
  const out: Record<string, unknown> = {};
  for (const d of spec.smart ?? []) {
    const k = `${spec.name}${d.name}`;
    const serial = d.type === "nvme" ? `S6${hexId(k, 10).toUpperCase()}` : `ZL${hexId(k, 6).toUpperCase()}`;
    const capacity = Math.round(d.capacityTB * 1e12);
    const attrs =
      d.type === "nvme"
        ? [
            { name: "CriticalWarning", raw: 0 },
            { name: "Temperature", raw: d.temp, rs: `${d.temp} Celsius` },
            { name: "AvailableSpare", raw: 100 },
            { name: "PercentageUsed", raw: Math.round(d.hours / 1200) },
            { name: "DataUnitsRead", raw: d.hours * 51_000 },
            { name: "DataUnitsWritten", raw: d.hours * 73_000 },
            { name: "PowerCycles", raw: 40 + (hash32(k) % 60) },
            { name: "PowerOnHours", raw: d.hours },
            { name: "UnsafeShutdowns", raw: 3 + (hash32(k) % 9) },
            { name: "MediaErrors", raw: 0 },
            { name: "NumErrLogEntries", raw: 0 },
          ]
        : [
            { id: 1, name: "Raw_Read_Error_Rate", v: d.failing ? 72 : 100, w: d.failing ? 64 : 100, t: 44, raw: d.failing ? 18_403_221 : 0 },
            { id: 3, name: "Spin_Up_Time", v: 95, w: 92, t: 0, raw: 4352 },
            { id: 4, name: "Start_Stop_Count", v: 100, w: 100, t: 20, raw: 61 },
            { id: 5, name: "Reallocated_Sector_Ct", v: d.failing ? 3 : 100, w: d.failing ? 3 : 100, t: d.failing ? 10 : 5, raw: d.failing ? 3912 : 0, wf: d.failing ? "now" : undefined },
            { id: 9, name: "Power_On_Hours", v: d.failing ? 57 : 77, w: d.failing ? 57 : 77, t: 0, raw: d.hours },
            { id: 12, name: "Power_Cycle_Count", v: 100, w: 100, t: 20, raw: 58 },
            { id: 194, name: "Temperature_Celsius", v: 100 - d.temp, w: 45, t: 0, raw: d.temp, rs: `${d.temp} (Min/Max 21/52)` },
            { id: 197, name: "Current_Pending_Sector", v: d.failing ? 1 : 100, w: d.failing ? 1 : 100, t: 0, raw: d.failing ? 248 : 0 },
            { id: 198, name: "Offline_Uncorrectable", v: d.failing ? 1 : 100, w: d.failing ? 1 : 100, t: 0, raw: d.failing ? 248 : 0 },
            { id: 199, name: "UDMA_CRC_Error_Count", v: 200, w: 200, t: 0, raw: 0 },
          ];
    out[d.name] = {
      model: d.model,
      serial,
      firmware: d.type === "nvme" ? "4B2QJXD7" : d.failing ? "SN04" : "81.00A81",
      capacity,
      status: d.failing ? "FAILED" : "PASSED",
      diskName: d.name,
      diskType: d.type,
      temp: d.temp,
      attrs,
    };
  }
  return out;
}

export function zfsDetail(spec: SystemSpec, t: number) {
  return (spec.zfs ?? []).map((pool) => {
    const size = Math.round(pool.totalTiB * 1024 * GiB);
    const alloc = Math.round((size * pool.usedPct) / 100);
    const degraded = pool.health === "DEGRADED";
    return {
      name: pool.name,
      health: pool.health,
      status: degraded
        ? "One or more devices are faulted in response to persistent errors. Sufficient replicas exist for the pool to continue functioning in a degraded state."
        : "",
      size,
      alloc,
      free: size - alloc,
      scrub: degraded
        ? { state: "FINISHED", progress: `scrub repaired 1.2M in 09:41:12 with 0 errors on Sun Dec 13 09:41:12 2026`, errors: 0 }
        : { state: "FINISHED", progress: `scrub repaired 0B in 00:21:40 with 0 errors on Sun Dec 13 00:45:40 2026` },
      vdevs: pool.vdevs.map((v) => ({ name: v.name, state: v.state, readErrs: v.read ?? 0, writeErrs: v.write ?? 0, checksumErrs: v.cksum ?? 0 })),
      datasets: [
        { name: pool.name, used: alloc, avail: size - alloc, mount: `/mnt/${pool.name}` },
        { name: `${pool.name}/media`, used: Math.round(alloc * 0.62), avail: size - alloc, mount: `/mnt/${pool.name}/media` },
        { name: `${pool.name}/backups`, used: Math.round(alloc * 0.27), avail: size - alloc, mount: `/mnt/${pool.name}/backups` },
        { name: `${pool.name}/photos`, used: Math.round(alloc * 0.11), avail: size - alloc, mount: `/mnt/${pool.name}/photos` },
      ],
    };
  });
}

export function packageUpdates(spec: SystemSpec, now: number) {
  const list = spec.updates?.packages ?? [];
  return {
    manager: spec.updates?.manager ?? "apt",
    checkedAt: Math.floor(now / 3600) * 3600 - 1200,
    securityKnown: true,
    packages: list.map(([name, current, available, security]) => ({ name, current, available, security: !!security })),
  };
}

export function containerLogs(spec: SystemSpec, c: ContainerSpec, now: number): string {
  const lines: string[] = [];
  const img = c.image.split(":")[0];
  const templates: string[] = img.includes("postgres")
    ? ["LOG:  checkpoint starting: time", "LOG:  checkpoint complete: wrote 1843 buffers (11.2%); 0 WAL file(s) added, 0 removed, 2 recycled", "LOG:  automatic vacuum of table \"app.public.orders\": index scans: 1", "LOG:  duration: 1204.331 ms  statement: SELECT * FROM report_daily_sales($1)"]
    : img.includes("nginx") || img.includes("traefik")
      ? ['10.0.10.40 - - "GET /api/health HTTP/1.1" 200 2 "-" "uptime-kuma"', '172.18.0.1 - - "GET / HTTP/2.0" 200 5133', 'level=warning msg="Error while dialing backend" error="dial tcp 172.18.0.9:80: connect: connection refused"']
      : img.includes("minecraft")
        ? ["[Server thread/INFO]: Saving the game (this may take a moment!)", "[Server thread/INFO]: Saved the game", "[Server thread/INFO]: Steve joined the game", "[Server thread/WARN]: Can't keep up! Is the server overloaded? Running 2143ms or 42 ticks behind"]
        : c.health === "unhealthy"
          ? ["AH00558: apache2: Could not reliably determine the server's fully qualified domain name", "PHP Warning:  Redis::connect(): connection refused in /var/www/html/lib/private/Memcache/Redis.php on line 82", "healthcheck: curl -f http://localhost/status.php failed: HTTP 503"]
          : ["INFO  starting service", "INFO  listening on 0.0.0.0:" + (c.ports?.split(",")[0] ?? "8080"), "INFO  health check ok", "DEBUG cache hit ratio 0.97", "INFO  background job finished in 312ms"];
  for (let i = 40; i >= 1; i--) {
    const ts = new Date((now - i * 47) * 1000).toISOString();
    lines.push(`${ts} ${templates[hash32(`${spec.name}${c.name}${i}`) % templates.length]}`);
  }
  return lines.join("\n") + "\n";
}

export function containerInfo(spec: SystemSpec, c: ContainerSpec, now: number): string {
  const id = containerId(spec, c);
  const ports = (c.ports ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const info = {
    Id: id,
    Created: new Date((bootTime(spec, now) + 600) * 1000).toISOString(),
    Path: "/entrypoint.sh",
    Args: [],
    State: { Status: "running", Running: true, Paused: false, Restarting: false, OOMKilled: false, Dead: false, Pid: 1000 + (hash32(id) % 60000), ExitCode: 0, StartedAt: new Date((now - 3 * DAY) * 1000).toISOString(), ...(c.health && c.health !== "none" ? { Health: { Status: c.health, FailingStreak: c.health === "unhealthy" ? 7 : 0 } } : {}) },
    Image: `sha256:${hexId(c.image, 64)}`,
    Name: `/${c.name}`,
    RestartCount: c.health === "unhealthy" ? 3 : 0,
    Config: {
      Hostname: id.slice(0, 12),
      Image: c.image,
      Env: ["PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "TZ=Europe/Berlin"],
      Labels: { "com.docker.compose.project": spec.name === "pve-main" ? "homelab" : "app", "com.docker.compose.service": c.name },
      ExposedPorts: Object.fromEntries(ports.map((p) => [`${p}/tcp`, {}])),
    },
    HostConfig: { RestartPolicy: { Name: "unless-stopped", MaximumRetryCount: 0 }, NetworkMode: "bridge", Memory: 0 },
    NetworkSettings: { Ports: Object.fromEntries(ports.map((p) => [`${p}/tcp`, [{ HostIp: "0.0.0.0", HostPort: p }]])) },
    Mounts: [{ Type: "volume", Name: `${c.name}_data`, Source: `/var/lib/docker/volumes/${c.name}_data/_data`, Destination: "/data", RW: true }],
  };
  return JSON.stringify(info);
}

export function serviceDetails(spec: SystemSpec, s: ServiceSpec, now: number): Record<string, unknown> {
  const usec = (sec: number) => Math.round(sec * 1e6);
  const started = now - 3 * DAY - (hash32(s.name) % 40000);
  const failed = !!s.failed;
  return {
    Id: `${s.name}.service`,
    Names: [`${s.name}.service`],
    Description: s.description,
    LoadState: "loaded",
    ActiveState: failed ? "failed" : "active",
    SubState: failed ? "failed" : s.exitedOk ? "exited" : "running",
    UnitFileState: "enabled",
    UnitFilePreset: "enabled",
    FragmentPath: `/etc/systemd/system/${s.name}.service`,
    Documentation: s.name === "nginx" ? ["man:nginx(8)"] : [],
    Requires: ["system.slice", "sysinit.target"],
    Wants: ["network-online.target"],
    After: ["network.target", "network-online.target", "systemd-journald.socket", "basic.target"],
    Before: ["multi-user.target", "shutdown.target"],
    RequiredBy: [],
    Conflicts: ["shutdown.target"],
    TriggeredBy: s.name === "backup-sync" ? ["backup-sync.timer"] : [],
    Triggers: [],
    CanStart: true,
    CanStop: true,
    CanReload: s.name === "nginx",
    RefuseManualStart: false,
    RefuseManualStop: false,
    FreezerState: "running",
    InvocationID: hexId(`${spec.name}/${s.name}/inv`, 32),
    ActiveEnterTimestamp: failed ? 0 : usec(started),
    ActiveExitTimestamp: failed ? usec(now - 5 * HOUR) : 0,
    InactiveEnterTimestamp: failed ? usec(now - 5 * HOUR) : 0,
    MainPID: failed ? 0 : 400 + (hash32(s.name) % 30000),
    ExecMainPID: 400 + (hash32(s.name) % 30000),
    TasksCurrent: failed ? 0 : 2 + (hash32(s.name) % 30),
    TasksMax: 4915,
    MemoryCurrent: failed ? null : Math.round(s.memMB * MiB),
    MemoryPeak: Math.round(s.memMB * MiB * 1.4),
    MemoryLimit: null,
    CPUUsageNSec: failed ? 0 : Math.round(s.cpu * 3 * DAY * 1e7),
    NRestarts: failed ? 5 : 0,
    ExecMainStartTimestampRealtime: usec(started),
    Result: failed ? "exit-code" : "success",
  };
}

export function serviceLogs(spec: SystemSpec, s: ServiceSpec, now: number): string {
  const host = spec.hostname;
  const ts = (sec: number) => new Date(sec * 1000).toISOString().replace(/\.\d+Z$/, "+00:00");
  const lines: string[] = [];
  if (s.failed) {
    const at = now - 5 * HOUR;
    lines.push(
      `${ts(at - 30)} ${host} systemd[1]: Starting ${s.name}.service - ${s.description}...`,
      `${ts(at - 29)} ${host} backup-sync[48211]: rsync: [sender] connect to backup-vps (192.0.2.77) port 22: Connection timed out (110)`,
      `${ts(at - 28)} ${host} backup-sync[48211]: rsync error: error in socket IO (code 10) at clientserver.c(139) [sender=3.2.7]`,
      `${ts(at - 27)} ${host} systemd[1]: ${s.name}.service: Main process exited, code=exited, status=10/n/a`,
      `${ts(at - 27)} ${host} systemd[1]: ${s.name}.service: Failed with result 'exit-code'.`,
      `${ts(at - 27)} ${host} systemd[1]: Failed to start ${s.name}.service - ${s.description}.`,
    );
    return lines.join("\n") + "\n";
  }
  for (let i = 12; i >= 1; i--) {
    const at = now - i * 613;
    const msg =
      s.name === "nginx"
        ? `nginx[1123]: 2026/12/17 ${new Date(at * 1000).toISOString().slice(11, 19)} [warn] 1123#1123: *${48000 + i} upstream response is buffered to a temporary file`
        : s.name.startsWith("php")
          ? `php-fpm8.2[1180]: [WARNING] [pool www] seems busy (you may need to increase pm.start_servers), spawning 8 children`
          : s.name === "fail2ban"
            ? `fail2ban-server[901]: NOTICE [sshd] Ban 198.18.${i}.${(i * 37) % 250}`
            : `${s.name}[${700 + i}]: periodic task completed`;
    lines.push(`${ts(at)} ${host} ${msg}`);
  }
  return lines.join("\n") + "\n";
}

export function fingerprintFor(name: string) {
  return hexId(`fingerprint/${name}`, 40);
}

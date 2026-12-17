# Demo hub

A disposable local Beszel hub (the real `henrygd/beszel:0.21.2` image) filled with demo systems, 30 days of history and live data. A fake agent written in TypeScript plays the agent on every system, so systems are really **up** and the hub keeps receiving data, including the 1 second realtime mode.

Use it to try the app without touching a real hub. Nothing here talks to any other hub: the scripts only accept a hub on `localhost`.

## Start

Needs Docker and Bun 1.3+. No `bun install` is needed; the tools have no dependencies.

```sh
cd tools/demo-hub
bun run up      # start the hub, seed it if empty, run the fake agent in the foreground (Ctrl+C stops the agent)
bun run check   # in a second terminal: asserts the demo looks right, exits non-zero otherwise
```

| Script | What it does |
| --- | --- |
| `bun run up` | Starts the hub container, seeds it if it has no systems, then runs the fake agent in the foreground. |
| `bun run seed` | Starts the hub and seeds it if it has no systems. Systems go **down** a minute later unless the agent runs. |
| `bun run agent` | Runs only the fake agent against an already seeded hub. |
| `bun run check` | Logs in and checks statuses, history, alerts and every detail endpoint. Retries for up to `CHECK_TIMEOUT` seconds (default 150) so it can run right after `up`. |
| `bun run down` | Stops the hub container, keeps the data. |
| `bun run reset` | Stops the hub and deletes the `beszel-demo-data` volume. The next `up` seeds from scratch. |

Options (environment variables):

- `FLEET=100` adds `fleet-001` … `fleet-100`, simple systems with history, for performance testing. Only applied while seeding, so run `bun run reset` first. Pass the same `FLEET` to `check`.
- `DEMO_SEED=42` changes the generated numbers. The same seed always gives the same curves.
- `DEMO_HUB_URL=http://localhost:8090` if you map the hub to another port. Only `localhost` is accepted.

The history is generated relative to the moment of seeding. After a long break, run `bun run reset && bun run up` for fresh charts.

## Addresses and credentials

- Web UI and API: http://localhost:8090
- Android emulator: **http://10.0.2.2:8090**
- iOS simulator: http://localhost:8090

| User | Password | Role |
| --- | --- | --- |
| `demo@example.com` | `demo-password` | admin (also the PocketBase superuser, at http://localhost:8090/_/) |
| `readonly@example.com` | `demo-password` | readonly, sees all systems |

These credentials are public on purpose. Do not reuse them anywhere else.

## What each system demonstrates

| System | Status | Shows |
| --- | --- | --- |
| `pve-main` | up | Proxmox VE host: 14 Docker containers (one **unhealthy**, two with image updates), NVIDIA GPU, CPU/NVMe/GPU temperatures, fans, two extra filesystems, NVMe SMART data, package updates. |
| `nas-01` | up, needs attention | Root disk at **91 %** (grew from about 86 % over the month), active **Disk > 90 %** alert, ZFS pools `tank` (**DEGRADED**, one faulted disk) and `fastpool`, five SMART devices with `/dev/sdc` **FAILED**. |
| `db-primary` | up | postgres, pgbouncer, redis and friends. A **CPU spike** to about 95 % yesterday 14:20–15:05 UTC (with a resolved CPU alert in the history) and a small nightly vacuum bump. |
| `web-fra-1` | up | Nine systemd services with `backup-sync` **failed**, systemd details and journal logs, four network monitors (HTTPS with a certificate expiring in 23 days, ICMP, TCP, DNS), six package updates (three security). |
| `game-01` | up | Busy game server: high CPU and memory, four containers. |
| `mail-relay` | up | Tiny VPS with mail services, high memory and swap use. |
| `pi-garage` | **down** | Raspberry Pi (arm64) whose agent vanished about two hours before seeding. History stops there; the **Status** alert is active. |
| `backup-vps` | **paused** | Paused two days before seeding. Its agent is still connected, so resuming it in the app brings it back up. |

Also seeded for `demo@example.com`:

- Alerts: `pi-garage` Status and `nas-01` Disk (both **active**), plus inactive ones (`db-primary` CPU > 90, `pve-main` Temperature > 85, `game-01` Memory > 95, `web-fra-1` Status).
- Alert history: five resolved entries over the last two weeks. The hub itself adds unresolved entries for the active alerts and for the degraded ZFS pool.
- Quiet hours: one daily window 23:00–07:00. The hub compares only the UTC clock time, so this is 23:00–07:00 **UTC** (the web UI shows it in the browser's time zone).
- Notification settings with no email and no webhook, so the hub never tries to send anything.

History exists for every chart record type: `1m` (last hour), `10m` (12 h), `20m` (24 h), `120m` (7 days) and `480m` (30 days) in `system_stats`, `container_stats` and `network_monitor_stats`. From then on the hub writes and rolls up records itself.

## Not available

- **Proxmox guests.** Hub 0.21.2 has no Proxmox support (no `pve_guests` or `pve_stats` collections, no `/api/beszel/proxmox/guest`). It arrived later on Beszel's main branch. `pve-main` is a Proxmox host by kernel and name only.

## How it works

- `docker-compose.yml` runs the hub with `USER_EMAIL`/`USER_PASSWORD` and `DISABLE_SSH=true`.
- `src/seed.ts` creates users, systems, agent tokens, monitors, alerts and quiet hours through the REST API as superuser. PocketBase ignores `created` on API writes, so it then stops the hub, copies `data.db` out with `docker cp`, writes the history with `bun:sqlite` and copies it back.
- `src/agent.ts` opens one WebSocket per system to `/api/beszel/agent-connect` and answers the hub's CBOR requests (`src/cbor.ts`). It reads the agent tokens from the hub, re-scans every 30 s, and also serves systems you add in the app (with generic numbers).
- `src/scenario.ts` defines the systems. Every number is a function of seed, system, metric and time, so history and live values form one curve.

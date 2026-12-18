# Talking to a hub

A hub is a [PocketBase](https://pocketbase.io) server with extra routes. Checked against Beszel 0.21.2, the newest release. The source of truth is Beszel's own code. Read it at the tag `v0.21.2`, never on its `main` branch, which already has fields and routes no released hub knows (Proxmox guests, container stacks, `info.ls`, `info.cn`, monitor names). Treat those as optional until a release has them.

- Record shapes, with a comment on nearly every terse field: `internal/site/src/types.d.ts`
- Who may read and write what: `internal/hub/collections.go`
- Extra routes: `internal/hub/api.go`
- How the web dashboard uses all of it: `internal/site/src/lib` and `internal/site/src/components/routes`

## Sign-in

- `users` collection, email and password. `listAuthMethods()` says what a hub allows.
- When the hub requires a second step, `authWithPassword` fails with an `mfaId` in the response. Call `requestOTP(email)`, then `authWithOTP(otpId, code, { mfaId })`.
- Status 429 means too many attempts, not a wrong password. A hub allows 10 sign-ins a minute per address, so reuse the token.
- A 401 or 403 from a normal request may be an expired token or a missing permission. Confirm with `authRefresh()` before signing anyone out, and keep them signed in when the hub is merely unreachable.
- `GET /api/beszel/info` (signed in) returns the hub version as `v`. Before sign-in, `GET /api/beszel/first-run` identifies a Beszel hub, and the dashboard page contains `globalThis.BESZEL` with `HUB_VERSION`.
- `record.role` is `admin`, `user` or `readonly`.

## Systems and charts

- `systems` holds the latest summary in `info`. Ask for only `id,name,host,port,info,status` and subscribe to `*` for live changes. Pausing a system makes the hub clear most of `info`.
- Pause by updating `status` to `paused`; resume by updating it to `pending`. Both need a role other than `readonly`; PocketBase answers 404, not 403, when a rule forbids a write.
- History is in `system_stats`, `container_stats` and `network_monitor_stats`, one `type` per range:

| Range | `type` | Expected gap |
| --- | --- | --- |
| 1 minute | none, see below | 1 s |
| 1 hour | `1m` | 1 min |
| 12 hours | `10m` | 10 min |
| 24 hours | `20m` | 20 min |
| 1 week | `120m` | 2 h |
| 30 days | `480m` | 8 h |

- Break a chart line where the gap between records is well above the expected gap, so downtime shows as a hole.
- The 1 minute range is live only. Subscribe to the topic `rt_metrics` with the query `system=<id>`; events arrive under the full topic string including its options, and the hub polls the agent every second while someone listens, so unsubscribe when the screen closes.
- `systems.info` has deprecated fields too: `b` (MB/s, now `bb` in bytes) and `os` (now in `system_details`).
- In stats, percentages and bytes live side by side with deprecated fields in GB or MB (`m`, `mu`, `s`, `ns` and others). Prefer the byte arrays (`mem`, `swap`, `b`) and fall back to the old fields: history from before 0.21.1 still has them.

## Disks and storage pools

- `smart_devices` holds one record per disk, `zfs_pools` one per storage pool (ZFS, and Btrfs with a `b:<uuid>` name and its label in `display_name`). Both are readable by the system's users, and both send live events; subscribe with the query `filter=system='<id>'`.
- The hub fills them itself, by default once an hour (an agent can set another interval); a pool's health, name and `raw` also follow each agent report. `POST /api/beszel/smart/refresh` and `/api/beszel/zfs/refresh` make it ask the agent now; both refuse `readonly` users.
- Disk fields: `state` is `PASSED`, `WARNING` (eMMC wear, degraded mdraid) or `FAILED`, sometimes empty; `hours` and `cycles` are 0 when the disk did not report them. Each of `attributes` has `n` name, `id`, `v` normalized, `w` worst, `t` threshold, `rv` raw number, `rs` raw text and `wf` when failed. The agent leaves out zeros, so a missing `v`, `w`, `t` or `id` may be a zero. NVMe `DataUnitsRead` and `DataUnitsWritten` count units of 512,000 bytes.
- Pool fields: `health` as `zpool` says it; `status` is ZFS's advice for an unhealthy pool; `size`, `alloc` and `free` in bytes, physical device space when `raw` is true (then free is unknown); `scrub` `{state, progress, errors}`; `vdevs` `[{name, state, readErrs, writeErrs, checksumErrs}]`; `datasets` `[{name, used, avail, mount}]`; `details_updated` when those were last fetched. The web dashboard shows an online pool with device errors as needing attention.
- The hub adds `alerts_history` entries on its own when a disk's state or a pool's health gets worse.

## Network monitors

- `network_monitors` holds one record per monitor with its latest result; any user who can read its system can read it. Ask for `id,system,name,target,protocol,port,server,interval,skipTlsVerify,res,resMin1h,resMax1h,resAvg1h,loss1h,enabled,certInfo,created,updated`. `name` is not in 0.21.2.
- `protocol` is `icmp`, `tcp`, `http` or `dns`; an `http` monitor is HTTPS when `target` starts with `https://`. `port` counts for TCP only, `server` for DNS only.
- Response times (`res`, `res*1h`) are in microseconds. `res` is 0 when the last check got no answer, which the dashboard shows as down. `loss1h` is a percentage. `enabled: false` means paused.
- `certInfo` is `{ expires, issuer }` for HTTPS targets, `expires` in ms. The dashboard colours it under 14 days and red under 7.
- The hub saves results through PocketBase records, which send live events, only while someone subscribes to `network_monitors`; otherwise it writes the database directly. So subscribe to `network_monitors/*` while monitors are on screen.
- History is in `network_monitor_stats`, one record per monitor and period: `monitor`, `type` (as in the table above), `total_count`, `success_count`, `res_sum`, `res_min`, `res_max`. Unlike other collections, `created` is a number in ms, so filter with `created > <ms>`. Average = `res_sum / success_count`, loss = `(total_count - success_count) / total_count`.
- The dashboard shows a system's monitors on its page and every monitor on `/monitors`, opened from its menu. Its monitor sheet has no 1 minute range.
- Targets can hold credentials (`https://user:pass@host/?token=`): the app saves them without userinfo, query or fragment.

## Live updates

PocketBase uses server-sent events. React Native has no `EventSource`, and the PocketBase SDK never notices a dropped `react-native-sse` connection, so `src/hub` speaks the protocol itself: wait for `PB_CONNECT`, then POST the subscriptions. Connections drop when the app goes to the background: on return, fetch everything once and then resubscribe.

## Alerts

- Read `alerts`, `alerts_history` and `quiet_hours` directly. Each user sees only their own.
- `alerts_history` also has entries without an alert record, which the hub adds for failing disks and storage pools.
- Write alerts through `POST` and `DELETE /api/beszel/user-alerts`, which take several systems at once. `internal/site/src/lib/alerts.ts` lists every alert name with its unit and limits.
- Quiet hours are stored in UTC. For `daily` ones only the time of day counts, and a window may cross midnight.

## User settings

`user_settings.settings` is one JSON value shared with the web dashboard. Re-read it right before writing and change only your own keys. Push registrations are entries in its `webhooks` list ([ADR 0001](adr/0001-push-without-a-relay.md)).

## Services and package updates

- `systems.info.sv` is `[total, failed]` systemd services, `pu` is `[total, security]` pending package updates (`security` missing when the package manager does not mark them), and `jl` is true when the agent can read the system journal.
- `systemd_services` holds one row per service and system: `name`, `state` (0 active, 1 inactive, 2 failed, 3 activating, 4 deactivating, 5 reloading), `sub` (0 dead, 1 running, 2 exited, 3 failed, 4 unknown), `cpu` and `cpuPeak` in percent, `memory` and `memPeak` in bytes, and `updated` in ms since the epoch (a number, not a date). Rows of services that disappeared stay until a cleanup, so keep only rows within about 70 s of the newest `updated`, as the dashboard does. Agents report every 10 minutes.
- `GET /api/beszel/systemd/info?system=&service=` answers `{ details }`, systemd's unit properties under their D-Bus names (`ActiveState`, `Result`, `FragmentPath`, `MemoryCurrent`, …). Times are microseconds since the epoch, 0 meaning never; `null` for a limit means unlimited. Unlike the container routes, these always exist; a JSON 404 means the service is not monitored on that system.
- `GET /api/beszel/systemd/logs?system=&service=` answers `{ logs }`, the newest journal lines as text. It answers `""` both when there are none and when `info.jl` is false, so check `jl` to tell them apart.
- `GET /api/beszel/package-updates?system=` answers the agent's last check: `{ manager, checkedAt (s since the epoch), securityKnown, packages: [{ name, current?, available, security? }] }`. The counts in `info.pu` come from the same check, so reload the list only when they change. zypper counts security updates (`pu[1]`) without marking packages, so `securityKnown` is false while the count is set. A 500 means the agent did not answer, such as one too old to list updates.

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

## Live updates

PocketBase uses server-sent events. React Native has no `EventSource`, and the PocketBase SDK never notices a dropped `react-native-sse` connection, so `src/hub` speaks the protocol itself: wait for `PB_CONNECT`, then POST the subscriptions. Connections drop when the app goes to the background: on return, fetch everything once and then resubscribe.

## Alerts

- Read `alerts`, `alerts_history` and `quiet_hours` directly. Each user sees only their own.
- `alerts_history` also has entries without an alert record, which the hub adds for failing disks and storage pools.
- Write alerts through `POST` and `DELETE /api/beszel/user-alerts`, which take several systems at once. `internal/site/src/lib/alerts.ts` lists every alert name with its unit and limits.
- Quiet hours are stored in UTC. For `daily` ones only the time of day counts, and a window may cross midnight.

## User settings

`user_settings.settings` is one JSON value shared with the web dashboard. Re-read it right before writing and change only your own keys. Push registrations are entries in its `webhooks` list ([ADR 0001](adr/0001-push-without-a-relay.md)).

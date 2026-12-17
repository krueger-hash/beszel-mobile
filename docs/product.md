# Product scope

For people who already run a Beszel hub and want to check on it from their phone.

## v1

- **Hubs**: save several, one active at a time. Supports hub 0.21 and newer; older hubs get a message asking to update. Plain `http://` is allowed after a clear warning, because many hubs run on home networks.
- **Sign-in**: email and password, plus the emailed one-time code when the hub requires it. OAuth follows v1.
- **Viewing**: everything the web dashboard shows. That is systems, charts for every time range, containers with logs and details, GPUs, temperatures, system services, SMART disks, ZFS pools, network monitors and package updates. Proxmox guests join once a released hub supports them.
- **Changing**: pause and resume a system, edit your own alerts, edit quiet hours. The hub enforces roles; the app hides what a readonly user cannot do.
- **Notifications**: opt-in push, sent by the hub through Expo ([ADR 0001](adr/0001-push-without-a-relay.md)).
- **Language**: English, with all text kept ready for translation.

## Not in v1

Adding, editing or deleting systems; managing tokens, users or network monitors; merging several hubs into one view; home screen widgets; iOS builds.

## Speed budget

Measured with a release build on a mid-range Android phone.

| What | Budget |
| --- | --- |
| Saved data visible after a cold start | 1 s |
| Scrolling the systems screen with 100 systems | 60 fps |
| Chart drawn after its data arrives | 300 ms |

The last known data shows at once, marked with its age, while fresh data loads.

# Beszel Mobile

A phone client for people who already run Beszel, the self-hosted server monitor. It shows what a hub knows and sends a few changes back to it.

## Language

### Monitoring

**Hub**:
A running Beszel server that a person signs in to. It collects all data and decides what each user may see or change.
_Avoid_: Server, instance, backend

**Saved hub**:
A hub the app remembers, together with the sign-in for it.
_Avoid_: Account, profile, connection

**Active hub**:
The one saved hub whose systems the app is showing right now.
_Avoid_: Current server, selected account

**System**:
A machine that a hub monitors.
_Avoid_: Server, host, node, device

**Agent**:
The Beszel program on a system that reports to the hub. In this repo's contributor docs, write "coding agent" for the AI kind.
_Avoid_: Client, daemon

**Container**:
A Docker or Podman container running on a system.

**Health**:
The result of a container's own health check, said in words: healthy, unhealthy or starting. Containers without a health check have none.

**Stack**:
Containers started together, such as one Compose project. Only hubs newer than 0.21.2 report it.

**Network monitor**:
A check that one system's agent runs against a target on a schedule, by ping (ICMP), TCP, HTTP(S) or DNS, measuring response time and packet loss. It is down when the last check got no answer, and paused when a person turned it off. Its kind is how it reaches the target.
_Avoid_: Probe, uptime check, ping (for all kinds)

**Target**:
The address a network monitor checks, such as `https://shop.example.com` or `1.1.1.1`.

**Response time**:
How long a target took to answer one check.
_Avoid_: Latency, ping time

**Packet loss**:
The share of checks in a period that got no answer.

**Certificate expiry**:
When the TLS certificate an HTTPS monitor last saw stops being valid. Expired or within 7 days it shows red, within 14 days amber, as on the web dashboard.

**Container details**:
A container's info and logs, which the hub fetches from the agent on request. A hub can turn them off.

**Disk**:
A storage device of a system whose S.M.A.R.T. data the agent reports, such as `/dev/sda`. Agents also report eMMC storage and Linux software RAID arrays this way.
_Avoid_: Drive, SMART device

**Disk status**:
A disk's own verdict on itself: passed, warning or failed. Failed shows as down, anything but passed as needing attention.
_Avoid_: Disk health (health is a container's check)

**Storage pool**:
A ZFS pool or Btrfs filesystem spanning one or more disks, with its health, use, devices and datasets.
_Avoid_: Zpool, volume, array

**Pool health**:
ZFS's word for the state of a storage pool or one of its devices: online, degraded, faulted, offline, unavailable, removed or suspended.

**Service**:
A systemd service on a Linux system, as its agent reports it about every 10 minutes. A **failed** service is one systemd marks as failed.
_Avoid_: Unit, daemon

**Service details**:
What systemd says about a service right now, and its latest journal lines, which the hub fetches from the agent on request. Journal lines need an agent that can read the system journal.

**Package update**:
A newer version of an installed package that the system's package manager offers, found by the agent's own periodic check. A **security update** is one the package manager marks as fixing a security problem; not every package manager marks them.
_Avoid_: Upgrade, patch

**Live**:
The app holds an open connection to the active hub and shows changes as they happen.
_Avoid_: Online, synced

**Data age**:
How long ago the data on screen was last confirmed by the hub. Zero while live.

**Polling**:
The connection state in which the hub answers but live updates do not arrive, so the app reloads data on a schedule.

### System status

**Up**:
The hub is receiving data from the system.
_Avoid_: Online, healthy

**Down**:
The hub has lost contact with the system.
_Avoid_: Offline, dead

**Paused**:
A person told the hub to stop monitoring the system. The machine itself keeps running.
_Avoid_: Stopped, disabled

**Pending**:
The system was added to the hub but has not reported yet.

**Needs attention**:
The system is up but has at least one active alert. Down systems are not counted here.
_Avoid_: Warning, unhealthy, degraded

### Alerts

**Alert**:
A rule, owned by one user, that watches one metric or the status of one system.
_Avoid_: Notification, alarm

**Alert kind**:
What an alert watches, such as Status, CPU usage or Temperature, with its own threshold, unit and duration limits. The hub calls it the alert's name.
_Avoid_: Alert type, rule type

**Active alert**:
An alert whose condition is met right now.
_Avoid_: Triggered alert, incident

**Alert history**:
The record of past times an alert became active and when it resolved.

**Quiet hours**:
A time window in which the hub sends no notifications. Alerts still become active.
_Avoid_: Do not disturb, mute, snooze

**Notification**:
A message the hub sends when an alert becomes active or resolves.

**Push registration**:
One phone's opt-in to receive notifications from one saved hub.
_Avoid_: Subscription, device token

### Showing data

**Rings**:
Three concentric rings for one system's CPU, memory and disk use, read outside in. Down, paused and pending systems show empty rings.
_Avoid_: Gauges, donuts, activity rings

**Ring card**:
A system shown as a card with its rings, name and status words, two to a row.
_Avoid_: Tile

**Compact row**:
A system shown as one short row with small rings, about ten to a screen.
_Avoid_: List item, condensed view

**Offending value**:
A ring value that caused an active alert, shown on an amber fill.

**Time range**:
How far back a chart reaches from now: 1 minute, 1 hour, 12 hours, 24 hours, 1 week or 30 days.
_Avoid_: Period, window, zoom

**Gap**:
A stretch of a time range with no records, such as while a system was down. Charts leave a hole there instead of joining across it.
_Avoid_: Outage (unless the system was down), missing data point

**Scrubbing**:
Moving a finger along a chart to read the value and time at that point. Charts on one screen scrub together.
_Avoid_: Hover, tooltip

**Saved data**:
Values from an earlier visit, shown while the hub cannot be reached, always marked with their age.
_Avoid_: Cache, offline data, stale data (in UI text)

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

# Push goes from the hub straight to Expo, with no relay

Hubs are self-hosted and can only send alerts by email or webhook, and a relay shipped to hub owners would need our private FCM key. The app instead adds a `generic://exp.host/--/api/v2/push/send` webhook holding the phone's Expo push token to the user's own hub notification settings, so the hub posts to Expo directly and we host nothing.

## Considered Options

- **A relay we host**: rejected for running costs, uptime duty, and seeing everyone's alerts.
- **A relay each hub owner hosts**: rejected because it would need our FCM credentials.
- **ntfy or Gotify only**: still available through Beszel itself and the private alternative, but needs a second app.

## Consequences

- Alert text passes through Expo and Google, so push stays off until the user opts in.
- Expo's enhanced push security must stay off for this project, because hubs cannot send our access token. Push tokens are therefore secrets: never log them.
- Webhooks share one settings record with other preferences. Registering must re-read the record and change only our own entry.
- Expo answers HTTP 200 even for a dead token, so the hub never notices one. The app must refresh or remove its own registration.
- Payload format was checked against shoutrrr v0.23.0 (Beszel 0.21.2) and v0.26.0 (its development branch) with a dummy token. Delivery to a real phone is not yet proven.

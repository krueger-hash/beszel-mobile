# Security

Beszel Mobile signs in to your Beszel hub and keeps your hub's address and sign-in token on your phone, so a flaw in it can expose your servers.

## Report a vulnerability

Report it privately: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue or pull request for it.

Include what you found, the app and hub versions (Settings shows both), and the steps that show the problem. You should get an answer within a week.

## In scope

- The app: how it stores hub addresses and tokens, how it handles your password at sign-in, how it talks to a hub, and what it shows or logs.
- The release workflow and the signed APKs on the releases page.

Flaws in Beszel itself, the hub or the agent, belong to the [Beszel project](https://github.com/henrygd/beszel/security). The demo hub in `tools/demo-hub` is for local development only and uses public credentials on purpose.

## Supported versions

Only the latest release gets fixes.

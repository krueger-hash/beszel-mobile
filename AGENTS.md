# Beszel Mobile

A React Native client for [Beszel](https://github.com/henrygd/beszel) hubs. Android ships first; iOS follows from the same code.

## Before you write code

- **Words**: use the terms in [GLOSSARY.md](GLOSSARY.md) in code, UI and issues. Add a term when you introduce a concept.
- **Scope**: [docs/product.md](docs/product.md) says what v1 does, what it leaves out, and the speed budget.
- **Screens**: read [docs/design.md](docs/design.md) before building or changing any UI.
- **Hub data**: read [docs/hub-api.md](docs/hub-api.md) before calling the hub. Field names are terse and some are deprecated.
- **Decisions**: [docs/adr/](docs/adr/) explains choices that look odd. Add one when a choice is hard to reverse, surprising, and a real trade-off.
- **Libraries**: Expo and React Native change every release. Read the docs for the versions in `package.json` (`https://docs.expo.dev/versions/v58.0.0/`), and add packages with `bunx expo install`.

## Working

- `bun run check` is the gate: types, lint, formatting, tests. Run it before every push.
- Test against the demo hub in [tools/demo-hub](tools/demo-hub/README.md). Real hubs belong to people: connect to one only when the user asks.
- `android/` is generated. Change native behaviour through `app.json` and config plugins.
- Expo Go cannot run this app because it has native modules. Use a development build (`bun run apk --debug`, then `bunx expo start --dev-client`), or a release APK (`bun run apk`).
- On Windows, build only through `bun run apk`; plain Gradle or `expo run:android` fails on path length. Gradle needs JDK 17 or 21: set `JAVA_HOME` if `java -version` says otherwise.

## Code

- Routes in `src/app` stay thin: they read the URL and render a feature. Features live in `src/features/<name>`, shared UI in `src/components`, hub access in `src/hub`.
- Only `src/hub` talks to PocketBase. It turns terse hub records into named, typed values, and the rest of the app sees only those.
- Colours, spacing and fonts come from `src/theme/tokens.ts`; text goes through `AppText`.
- Tests sit beside the file they cover. Test behaviour through a module's public interface.
- Every screen handles loading, empty, stale (saved data while offline) and error states.

## Security

- Auth tokens, passwords and push tokens live only in `expo-secure-store`. Keep them out of logs, errors, MMKV and test fixtures.
- Clear a hub's cached data and push registration when its saved hub is removed.

## Delivering

1. Take one GitHub issue. Branch from `main`, named `<issue>-<slug>`.
2. Open a pull request that closes the issue, with a screenshot or recording for UI changes.
3. Get a review from an agent that did not write the code.
4. Merge by squash once the `Check` job is green on the latest commit **and** that review has no open findings. GitHub does not enforce this while the repo is private, so confirm both yourself.

Leave these to the user: repo visibility, releases, store listings, signing keys, and anything that costs money.

CI jobs run on `ubicloud-standard-2`. Only the APK build in the release workflow uses `ubicloud-standard-4`, because it needs the memory.

## Delegating

Use Opus 5.5 at medium effort, with at most 4 agents running at once. Agents that write code in parallel each get their own worktree and separate files.

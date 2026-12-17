<img src="assets/icon.svg" width="64" height="64" alt="">

# Beszel Mobile

See how your servers are doing from your phone. A fast, native-feeling client for [Beszel](https://github.com/henrygd/beszel) hubs, for Android first and iOS later.

> Early development. There is no release yet.

![The systems, system and alerts screens as designed](docs/design/rings-dark.png)

This is an independent project. It is not made or endorsed by the Beszel project.

## Run it

You need [bun](https://bun.sh), the Android SDK, JDK 17 or 21, and Docker for the demo hub.

```sh
bun install
bun run apk --debug         # builds a development APK for the emulator; install it with adb
bunx expo start --dev-client
```

The [demo hub](tools/demo-hub/README.md) gives you a local Beszel hub with live sample data. An Android emulator reaches it at `http://10.0.2.2:8090`.

## Contribute

[AGENTS.md](AGENTS.md) covers how the code is organised and how changes get merged, for people and coding agents alike. `bun run check` runs everything CI does except the bundle.

## Licence

[MIT](LICENSE)

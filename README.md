<img src="assets/icon.svg" width="64" height="64" alt="">

# Beszel Mobile

See how your servers are doing from your phone. A fast, native-feeling client for [Beszel](https://github.com/henrygd/beszel) hubs, for Android first and iOS later.

> Early development. Android pre-releases are on the [releases page](https://github.com/krueger-hash/beszel-mobile/releases); expect rough edges.

![The systems, system and alerts screens as designed](docs/design/rings-dark.png)

This is an independent project. It is not made or endorsed by the Beszel project.

## Install

Download the APK from the [latest release](https://github.com/krueger-hash/beszel-mobile/releases) and open it on your phone. Android asks you to allow installs from your browser or file manager first. The APK is for 64-bit ARM (arm64-v8a) phones, which covers almost every phone from the last several years. The app works with hub 0.21 and newer.

Each release also has a `.sha256` file. To check that the APK is the one that was built and signed here:

```sh
sha256sum -c beszel-mobile-v0.1.0.apk.sha256
apksigner verify --print-certs beszel-mobile-v0.1.0.apk   # from the Android SDK build-tools
```

The certificate SHA-256 digest must be `b5db912c80f72ea6bdaa2fdad50bafd11dafee63378a7c29f3f623954eda5cc8`. Android only installs an update signed with the same certificate, so updates from a release keep your saved hubs.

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

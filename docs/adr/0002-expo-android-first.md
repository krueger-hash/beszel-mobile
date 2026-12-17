# One Expo codebase, Android first

v1 ships only for Android, but the code stays cross-platform so iOS can follow without a rewrite. Expo was chosen over plain React Native because the maintainer develops on Windows, where iOS can only be built in the cloud, and because push (ADR 0001) relies on Expo's push service. Android-only native code needs a documented reason and an iOS path.

# Motli apps

The [web surface](../web) as desktop and mobile apps, with [Tauri](https://tauri.app) 2. The app is the web surface's build in a native window (a system web view: WebKit on macOS, iOS and Linux, WebView2 on Windows, Android's WebView), so everything the web surface does, the apps do: the games, the themes and sound, the game editor (games are kept in the app), and online play peer to peer over WebRTC, with browsers and terminals too. The Rust side only opens the window; there are no commands, and the window has only Tauri's default permissions.

## Desktop

Needs [Rust](https://rustup.rs) and [the system dependencies for your platform](https://tauri.app/start/prerequisites/).

```
npm run app                          # develop: the web dev server, in the app's window
npm run build -w @motli/tauri        # build the app and its installers
npm run build -w @motli/tauri -- --bundles app   # macOS: just motli.app
```

Builds land in `src-tauri/target/release/bundle`. The first build compiles Tauri and takes a few minutes, and `src-tauri/target` grows to a GB or so.

## Mobile

Needs the platform's tools as well: Xcode for iOS (on a Mac), and Android Studio with the SDK, NDK and a recent JDK for Android, with `ANDROID_HOME` and `NDK_HOME` set (see [Tauri's prerequisites](https://tauri.app/start/prerequisites/#configure-for-mobile-targets)). The Rust targets are added with `rustup target add` (e.g. `aarch64-apple-ios aarch64-apple-ios-sim`, or `aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`).

```
npm run ios -w @motli/tauri -- init       # once: generates the Xcode project in src-tauri/gen/apple
npm run ios -w @motli/tauri -- dev        # run on a simulator or device
npm run ios -w @motli/tauri -- build

npm run android -w @motli/tauri -- init   # once: src-tauri/gen/android
npm run android -w @motli/tauri -- dev
npm run android -w @motli/tauri -- build
```

In development the phone loads the web dev server over the network, so Tauri gives Vite an address to listen on (`TAURI_DEV_HOST`, used in `ts/web/vite.config.mts`).

## How it fits together

- `src-tauri/tauri.conf.json`: the window, the bundle, and the content security policy. Dev runs `npm run dev` in `ts/web` and loads it from `localhost:5173`; builds run `npm run build` there and bundle `ts/web/dist`, the dictionary and tiles included.
- `src-tauri/src/lib.rs`: the app, whose `run` is also the entry point the iOS and Android projects call; `main.rs` runs it on desktop.
- `src-tauri/capabilities/default.json`: what the window may do.
- `icon.svg`: the icon, from which `npm run icon -w @motli/tauri` makes every size for every platform in `src-tauri/icons`.

The content security policy only lets the page load the app's own files and fonts from Google Fonts, and run its own scripts, without evaluating strings as code. So the game editor checks files with a schema validator compiled ahead of time (`ts/web/src/editor/gameValidator.generated.js`), rather than compiling one at runtime.

## Known gaps

- Fonts come from Google Fonts, so offline, the system's fonts are used instead.
- The game editor's **Download** relies on browser downloads, which the apps' web views may not support; saving files would need Tauri's dialog plugin.
- The layout doesn't yet keep clear of notches and rounded corners on phones (safe areas).
- On Linux, WebKitGTK often has WebRTC turned off, so online play may not work there.

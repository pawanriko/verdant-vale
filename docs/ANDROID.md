# Android build & performance

Verdant Vale is Android-first (landscape recommended) and also runs in desktop/mobile browsers.

## Prerequisites

- Node.js 20+ and npm
- JDK 21 (the current Capacitor template compiles Java at release 21)
- Android SDK Platform + build-tools (this repo's generated project targets SDK 37 in `android/variables.gradle`)
- Optional: a physical Android phone with USB debugging, or an Android emulator with a 120/144 Hz display profile for FPS-limit testing

For the current build, Temurin JDK 21.0.13.1 and Android SDK platforms 35/36/37 + build-tools + platform-tools were installed under `E:\dev\jdk21` and `E:\dev\android-sdk` on the development machine, and the `android/` Capacitor project was generated from `capacitor.config.json` with `JAVA_HOME=E:\dev\jdk21`, `ANDROID_SDK_ROOT=E:\dev\android-sdk`, `GRADLE_USER_HOME=E:\dev\gradle-home`.

## First-time Android project setup

```powershell
cd D:\projects\verdant-vale
npm install
npm run cap:add        # creates android/ from capacitor.config.json (first time only)
npm run cap:sync       # builds dist/ and syncs web assets into android/
npm run android:open   # opens the project in Android Studio
```

In Android Studio: select a device/emulator, then Run ▶. Or from the shell after syncing:

```powershell
cd android
.\gradlew.bat assembleDebug
# APK: android\app\build\outputs\apk\debug\app-debug.apk
```

Release builds: use Android Studio **Build → Generate Signed App Bundle/APK** with your own keystore (never commit keys/passwords), or configure signing in `android/app/build.gradle` locally.

After every web/code change, re-run `npm run cap:sync` (it rebuilds `dist/` first) before building in Android Studio.

## Run in a browser without Android tooling

```powershell
npm run dev      # development server
npm run preview  # production build preview (after npm run build)
```

## Performance presets & FPS limits

Settings → Display & performance:

| Preset | Intended device | What changes |
|---|---|---|
| Balanced | weaker/older phones | direct render (no bloom chain), pixel-ratio cap 1.0, low terrain LOD, 1024 shadows, fewer grass tufts |
| High | mainstream phones | bloom + colour grade, pixel-ratio cap 1.5, high terrain LOD, 2048 shadows |
| Ultra | flagship 120/144 Hz phones | bloom + grade, pixel-ratio cap 2.0, high LOD, 2048 shadows |

- FPS limit options: Display (uncapped), 60, 90, 120, 144. A limit can never exceed the panel refresh rate or the GPU's capability.
- Adaptive resolution (on by default) lowers pixel ratio when measured p95 frame time exceeds the target, and raises it again when there is headroom.
- Render resolution slider (60–125%) multiplies the preset pixel-ratio cap.
- Shadows and Bloom & glow can be toggled independently; colour grade works even with bloom off.

Measured during development (Intel HD 4000 laptop, earlier build): ~40–46 FPS at 720p. The Android emulator/headless QA in this pass proved input, realms, weather and UI function with zero console errors, but its software renderer cannot prove phone FPS. Test on real hardware before claiming 120/144 FPS.

## Android behaviours to know

- Landscape is recommended; portrait works with a compact stacked HUD.
- Safe-area insets are respected for the stick, buttons, minimap and settings.
- Touch controls support simultaneous stick + camera drag + flight/run/interact/rest.
- Layout can be resized, made transparent, shifted, and swapped for left-handers in Settings → Controls.
- Progress (lights, gardens, realms, profile, settings) persists in the WebView's local storage; clearing app data resets it.
- Audio starts after the first touch/key press (Android WebView autoplay policy) and suspends when the app is backgrounded.

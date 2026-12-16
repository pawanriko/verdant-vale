# Android storage budget

The ceiling is **1,000,000,000 bytes on the phone**. No world downloads,
no asset padding. The scenes are built from shared local assets and seeded
geometry. Only the active world's scene and physics world are constructed.

`npm run build` checks manifest sizes against **dist** after Vite. It budgets
the entire distribution plus a provisional APK (distribution + 30 MB) and
120 MB for native extraction, compiled code, WebView storage, saves and cache.
Run `node scripts/check-asset-budget.mjs android/app/build/outputs/apk/debug/app-debug.apk`
after Gradle to replace the provisional APK with actual file bytes. This
deliberately counts a second uncompressed web copy as contingency. The share
sheet now reuses a single PNG cache path. Old cache entries from previous
versions and OS-managed caches may persist.

The reserve is an assumption, not a measured limit or an enforced cache quota.
Before store release check Android Settings → Apps → Verdant Vale → Storage
after visiting each world, saving in each slot, sharing photos and restarting.
Include app size, data, downloads and cache. See [release measurements](THREAD-REPORT.md).

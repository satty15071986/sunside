# SunSide – rules for changes
- Plain static site, no build step. Libraries live in vendor/ (three 0.160, Leaflet 1.9.4, d3-geo, topojson, tz-lookup).
- Every push to main publishes to GitHub Pages automatically after `node test/sun.test.mjs` passes.
- Bump VERSION in js/app.js on every change (v1.0.0 = car).
- External services (free, no key): OSRM demo router, Photon search, OpenStreetMap tiles. Keep attribution in the footer.
- Sun side: rel = (sun azimuth − car heading) mod 360; 0–180 = right. Heading is averaged over ±250 m.
- Place search: Ola Maps autocomplete when `OLA_MAPS_KEY` in js/config.js is set (India-wide apartments/landmarks), else Photon. Pin button opens a map picker (works without any key).
- Android app: Capacitor shell in android/ that opens the live site (server.url), so web changes reach the app automatically. GitHub Actions (android.yml) builds a signed APK when android/ or capacitor.config.json changes and publishes it as release `app-v<versionName>`; download: https://github.com/satty15071986/sunside/releases/latest/download/sunside.apk
- Native change = bump versionCode+versionName in android/app/build.gradle, appendUserAgent in capacitor.config.json, and "app" in version.json (shows the in-app "Update now" bar on older apps).
- Signing key: made by the workflow on its first run, saved only as android/sunside-release.jks.enc (locked with the SIGNING_PASSPHRASE repo secret, which only the owner knows). Never commit the decrypted .jks; never delete the .enc (phones could no longer update).

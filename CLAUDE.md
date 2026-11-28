# SunSide – rules for changes
- Plain static site, no build step. Libraries live in vendor/ (three 0.160, Leaflet 1.9.4, d3-geo, topojson, tz-lookup).
- Every push to main publishes to GitHub Pages automatically after `node test/sun.test.mjs` passes.
- Bump VERSION in js/app.js on every change (v1.0.0 = car).
- External services (free, no key): OSRM demo router, Photon search, OpenStreetMap tiles. Keep attribution in the footer.
- Sun side: rel = (sun azimuth − car heading) mod 360; 0–180 = right. Heading is averaged over ±250 m.
- Place search: Ola Maps autocomplete when `OLA_MAPS_KEY` in js/config.js is set (India-wide apartments/landmarks), else Photon. Pin button opens a map picker (works without any key).

# SunSide

Which side of the car gets the sun? Pick a road trip and a start time; SunSide follows the real road (OpenStreetMap / OSRM) and the real sun (NOAA solar formula), minute by minute, and shows the answer on a 3D globe and a 2D map.

- `js/sun.js` – sun position, subsolar point, bearings
- `js/trip.js` – route sampling, left/right classification, verdict, time zones
- `js/globe.js` – Three.js globe (day/night, atmosphere, markers, route, camera moves)
- `js/app.js` – search (Photon), routing (OSRM), UI, Leaflet map
- `vendor/`, `data/` – libraries and world map, served locally (no build step)

Run locally: `python3 -m http.server` then open http://localhost:8000. Test: `npm ci && node test/sun.test.mjs`.

Roadmap: v1 car · v2 flights (great-circle) · v3 trains.

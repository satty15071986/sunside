# Akash

What's in my sky? Stand on the roof and match the app with the real sky: the Sun, Moon (real phase), Venus, the planets, the North Star and ~1,600 stars for your place and time, in a Sky view (planetarium dome, "Point phone" compass) and a Space view (Earth, Moon and Sun from outside).

- `index.html`, `astro.css`, `style.css` – the page
- `js/astro.js` – UI, place, time stepping, Moon card, "Where to look", Android update bar
- `js/astrosky.js` – Sky view (Three.js dome, stars, constellations, Sun/Moon/planets)
- `js/astrospace.js` – Space view; `js/earth.js` – globe texture and lat/lon helper
- `js/astro-core.js` – all astronomy maths (Astronomy Engine), checked by `test/astro.test.mjs`
- `vendor/`, `data/` – libraries, star catalogue and world map, served locally (no build step)

Run locally: `python3 -m http.server` then open http://localhost:8000. Test: `npm ci && node test/astro.test.mjs`.

Until v1.6.1 this repo was SunSide (which side of the car gets the sun); that code is in the git history.

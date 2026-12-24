# Alaska Ski Touring Pilot

A phone-first ski touring planner for one continuous piece of Southcentral Alaska: Turnagain Pass in the southwest, Hatcher Pass in the northwest, Thompson Pass in the east. It started as a pilot to measure build cost. Static files only: no backend, no keys, no paid services, no build step.

![Screenshots](docs/screenshot.webp)

**Planning aid only.** The track finder reads slope angle, trees, trails, roads and creeks. It does not know about snowpack, cornices or open water. It **warns** about avalanche slopes above the line but does **not** route around them. Read the full forecast and make your own call.

## What it does

| Feature | How |
|---|---|
| Dark shaded relief | MapLibre GL JS 6.23.1, bundled in `vendor/` |
| Contours in feet | Drawn in the browser by maplibre-contour. Thin/bold lines: 100/500 ft at mid zoom, down to 20/100 ft zoomed in |
| Creeks, lakes, glaciers, roads, trails, parking, restrooms, camps, names | OpenStreetMap data (via Overture Maps) and USGS names, stored in `data/` |
| Forest tint | Meta/WRI 1 m canopy height, reduced to the share of each 9 m cell under trees 3 m or taller |
| Slope angle, 27° to 50°+ | Computed in the browser from AWS Terrain Tiles at about 9 m per pixel. Zoomed out, each pixel shows the steepest ground it covers |
| First-use walkthrough | Twelve steps with a spotlight and arrow on the real app: check the sky, pick a pass, open the forecast, draw a line up Tincan, run the line check. Only the lit control works until it is tapped. Runs once; **How to use** plays it again |
| One continuous area | Clouds, snow, wind, slope angle, routing and the avalanche feed work across the whole map, about 340 miles on a side. Full trails, creeks, names, trees and checked elevation cover 150 by 130 miles, from Seward and the Chugach Front Range to Hatcher and Thompson Pass; further out there are only main roads, rivers, water and ice. Ground data loads in tiles as you move |
| Avalanche forecast | A small danger rose on the map: ring color is the rating by elevation (center is highest), strong color marks the aspects where the forecast names a problem, faded is not safe. Tap it for the full forecast. avalanche.org feed for the zone under the map: danger by elevation, problems by aspect and elevation, bottom line, next-day outlook. Expired, undated or missing ratings are marked. Observations are a link to each center |
| Where to ski: regional clouds, 6 days | Zoomed out, all six areas at once: dimmed ground is clear, bright white is cloud, blue is snow or rain, and each area is tagged Clear (under 30% cloud), Sun/Cloud (30 to 70%), Cloudy or Stormy at the slider's hour. Points are about 8 to 9 miles apart in the test area and 35 around it. The fine cloud texture is drawn, not forecast. Not shown when zoomed in |
| New snow and wind, 6 days | Open-Meteo, hourly, 323 points across the area, kept for one hour. Wind arrows thin out as you zoom out |
| Point forecast | ECMWF, GFS, ICON, GEM and RRFS side by side, with agree / mixed / split |
| Line check | Clear sky yes or no, danger, forecast problems the line crosses, terrain flags and weather at the time on the slider |
| Terrain flags | Avalanche slopes above, steep drop below, narrow ridge, glacier. From elevation and the map only |
| Trip timeline | Counts back from dark: leave home, start, turn around, back at the car |
| Safety notes | Survival, avalanche and glacier, each acknowledged before first use |
| Up-track | Tap start, tap end. Roads and trails cost about half of open ground, thick trees up to four times as much. Climbing, losing height, sidehilling and creek beds all cost extra. Cost rises steeply above 25°. Ground of 45° or more is blocked, except on mapped trails and within about 40 m of your two points |

If a feed cannot be reached, the app shows invented data labelled **SAMPLE**.

## Route checks (`tests/routes.mjs`, real terrain)

| Route | Result |
|---|---|
| Tincan lot to top of Tincan | 2.7 mi, 2.0 on the ski trail |
| Highway at the pass to Sunburst | 5.6 mi, 2.9 on road or trail, then straight up the drainage. Loses 135 ft |
| Eddie's lot to Eddie's ridge | 3.4 mi, 1.7 on the trail through the trees |
| Sunburst lot to Pastoral | 4.7 mi, up the drainage and over the shoulder |
| Sunburst lot to point 4,226 (Magnum side) | 3.9 mi |

End points were picked from the elevation data, because the open data has no points for Sunburst, Magnum or Eddies. No one has checked these lines on snow.

Four more checks in Hatcher Pass and Thompson Pass follow mapped trails where they exist: Hatch Peak 1.0 mi, Marmot 1.4 mi, Gold Mint valley 7.4 mi, Girls Mountain 4.3 mi.

## Test status (23 December 2026 UTC)

- 44 unit tests pass (`npm test`). Browser checks at phone size pass (`tests/browser.mjs`, `tests/scenarios.mjs`).
- avalanche.org: **tested live** in the browser for all six areas (Turnagain, Summit Lake, Seward, Chugach State Park, Hatcher, Thompson). Summit Lake, Seward and Chugach State Park get ratings by elevation on forecast days, less often than Turnagain. When a center publishes only a written summary, the app shows a level only if the text states one, marked "(from text)". On 23 December 2026, 1 of 54 Alaska summaries did, so most show "Summary, no rating". The elevation cutoffs for Seward and Chugach State Park are assumed to match Turnagain's.
- Open-Meteo: the cloud, snow, wind and five-model requests, including the 323-point one, are **untested live**. The shared address used for building was over the free daily limit, so they were tested with made-up answers in the documented format. If weather says SAMPLE on your phone, that fetch is failing.
- This version has only been checked in desktop Chromium emulating a phone.

## Known limits

- **Avalanche forecasts do not cover the whole area.** Between forecast zones the app says "No avalanche forecast here".
- **Hatcher Pass** publishes a conditions summary with no danger rating, so the app shows "No danger rating". **Thompson Pass** uses the Valdez center's Intermountain zone, which is not forecast every day.
- **Thompson Pass has only two named trails** in OpenStreetMap. Elsewhere the router finds its own way.
- "Slopes above" is a screen: 30° to 60° ground facing the line, 20° or more up from it, within about a mile. It is not a runout model and can miss or over-call.
- **Elevation fixes.** The AWS tiles have false cliffs, join lines and patched holes, inside which real steep slopes look gentle. Every one of the 9,152 slope tiles in the test area was compared with USGS data and 3,311 were replaced (`tools/data/mkdem.py`). Smaller faults remain in places (join lines under about 13 ft, small patches), and thin lines can still show in the gray relief. Further out nothing was checked.
- Clear means under 50% total cloud. Stormy means 0.02 in or more of water in the hour. Both cutoffs are first guesses.
- Not built: saved lines, offline maps and go alerts. When alerts are built, `isClear` in `js/weather.js` is the clear-sky input.
- **Trails are only as good as OpenStreetMap.** Mapped here: Tincan, Center Ridge, Blue Diamond, Johnson Pass and the Turnagain Pass Trail (which serves Eddie's). No ski trail is mapped up Sunburst, Magnum, Cornbiscuit, Pastoral or Seattle Ridge, so the router finds its own way there. Some creeks are drawn coarsely.
- Tree cover comes from satellite estimates. It can miss alders and brush under snow.
- The elevation data has a few small ring-shaped flaws near Eddie's that show as false steep spots.
- Clouds come from a coarse weather model. Expect valley-scale trends, not individual ridges.
- The red line is a corridor. It does not draw switchbacks. Time uses the Munter method (4 units an hour) with no breaks or trail-breaking.
- Local names such as Sunburst, Magnum, Cornbiscuit, Eddies and Seattle Ridge are missing: the open data used has no points for them. Add them in `tools/data/mkbase.py`.
- Straight-line distance is capped at 15 miles. The search looks 35% of that distance to each side, less on the longest diagonals. A new long line loads roughly 7 to 11 MB. The line check reads danger and weather for each part of the line at the time you would reach it, and says where no center forecasts. There is no offline mode.

## Run it locally

    npm start        # then open http://localhost:8080
    npm test

## Free hosting

**GitHub Pages** (needs a public repo on a free GitHub account)
1. Open the repo on GitHub: **Settings**, then **Pages**.
2. Under *Build and deployment*, set Source to **Deploy from a branch**.
3. Choose branch **main**, folder **/ (root)**, then **Save**.
4. In a minute or two the address appears at the top of that page: `https://<your-user>.github.io/<repo>/`.

**Cloudflare Pages** (works with a private repo)
1. Sign in at dash.cloudflare.com, then **Workers & Pages**, **Create**, **Pages**, **Connect to Git**.
2. Pick this repo. Framework preset **None**, build command **empty**, output directory **/**.
3. **Save and Deploy**. The address is `https://<project>.pages.dev`.

On Android, open the address in Chrome, then menu, **Add to Home screen**.

## Data credits

Elevation: AWS Terrain Tiles (USGS 3DEP and others). Roads, trails and most peaks: © OpenStreetMap contributors (ODbL) through Overture Maps. Tincan Peak height: USGS GNIS. Danger: avalanche.org with the Chugach, Hatcher Pass and Valdez avalanche centers. Trees: Meta and World Resources Institute canopy height (CC BY 4.0). Contours: maplibre-contour (BSD-3-Clause). Weather: Open-Meteo (CC BY 4.0, free tier is non-commercial). MapLibre GL JS: BSD-3-Clause.

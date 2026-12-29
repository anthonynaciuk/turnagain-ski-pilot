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
| Revelstoke, BC | The square around a 30-mile circle, picked from the area list. **Map and routes only**: relief, contours, slope angle, trails, trees, names, route finder, saved lines, offline areas, share card. No avalanche, weather or DIY information, and the controls for them are hidden. Lines into Glacier National Park say that it needs a winter permit |
| First-use walkthrough | Twelve steps with a spotlight and arrow on the real app: check the sky, pick a pass, open the forecast, draw a line up Tincan, run the line check. Only the lit control works until it is tapped. Runs once; **Help** plays it again |
| One continuous area | Clouds, snow, wind, slope angle, routing and the avalanche feed work across the whole map, about 340 miles on a side. Full trails, creeks, names, trees and checked elevation cover 150 by 130 miles, from Seward and the Chugach Front Range to Hatcher and Thompson Pass, plus 15 miles of ground data around each DIY station; further out there are only main roads, rivers, water and ice. Ground data loads in tiles as you move |
| Avalanche forecast | A small danger rose on the map: ring color is the rating by elevation (center is highest), strong color marks the aspects where the forecast names a problem, faded is not safe. Tap it for the full forecast. avalanche.org feed for the zone under the map: danger by elevation, problems by aspect and elevation, bottom line, next-day outlook. Expired, undated or missing ratings are marked. Observations are a link to each center |
| Forecast zones, zoomed out | Every zone of the Chugach, Hatcher and Valdez centers has a thin outline and light fill in the standard danger color: the highest elevation band for the day on the slider, including the center's next-day outlook. Gray means no current rating, not low danger. Fades out as you zoom in |
| Where to ski: regional clouds, 6 days | Zoomed out, all six areas at once: brown ground is clear, faint haze to solid white is thin to full cloud, blue dots to teal lines to green is light to heavy snow, gray strokes are rain, and each area is tagged Clear (under 30% cloud), Sun/Cloud (30 to 70%), Cloudy or Stormy at the slider's hour. Points are about 8 to 9 miles apart in the test area and 35 around it. The fine cloud texture is drawn, not forecast. Not shown when zoomed in |
| Snow in the next 24 hours, and wind | Open-Meteo, hourly, 323 points across the area, kept for one hour. A blue bar on the slider shows the hours being added up; it shortens where the forecast ends. A **+** marks the middle of the map while a weather layer is on, with that layer's value at that spot and time. Snowfall: faint blue under 1 in, blue 1 to 3, green 3 to 6, yellow 6 to 10, orange 10 to 16, red 16 to 24, violet 24 and up. Slope shading and danger use some of the same colors, so slope shading steps aside while Snow is on and danger shows as outlines. The line check's snow column looks **back** 24 hours from when you pass. Wind arrows thin out as you zoom out |
| Point forecast | ECMWF, GFS, ICON, GEM and RRFS side by side, with agree / mixed / split |
| DIY areas (on for everyone; can be turned off) | A personal danger estimate in nine 3-mile circles around weather stations, on ground no avalanche center covers. See below |
| Line check | Clear sky yes or no, danger, forecast problems the line crosses, terrain flags and weather at the time on the slider |
| Terrain flags | Avalanche slopes above, steep drop below, narrow ridge, glacier. From elevation and the map only |
| Trip timeline | Counts back from dark: leave home, start, turn around, back at the car |
| Safety notes | Survival, avalanche and glacier, each acknowledged before first use |
| Steep faces | Put a middle point on open ground of 38° or more and the line may cross that face up to 55°: connected ground of 30° or more facing within 60° of the same way, up to 250 m to each side, from its foot to where the climb tops out. A point in a chute keeps the chute rules unless they block the line or make it over 1.5 times longer. The card, the line check and a pink band on the map warn about it. The app never picks such a face by itself |
| Up-track | Tap start, tap end. Roads and trails cost about half of open ground, thick trees up to four times as much. Climbing, losing height, sidehilling and creek beds all cost extra. Cost rises steeply above 25°. Ground of 45° or more is blocked, except on mapped trails, in narrow chutes (up to 52°) and within about 40 m of your points. **Add middle point** makes the line pass through a place you tap |
| Room for the map | With a line drawn the card folds to its numbers, a short avalanche warning, one row of actions and the day slider, so the map keeps about two thirds of the screen or more. *More*, a tap on the warning or a pull up shows the rest |
| Middle points | Up to three, optional. The line takes them in the order they were added; drag one to move it, tap it to remove it. The 15 mile limit is the sum of the straight lines from start through each point to the end |
| Offline maps | Tap Offline, then Save the area on the map: a square about 18 miles across. With no signal the map, slope angles, route finder and saved lines still work there. Every saved forecast shows when it was read, weather older than four days is dropped, and an expired danger rating stops counting. Forecasts refresh only when the app is opened with signal. A phone low on space can clear saved maps |
| Webcams | A link at the bottom of the map opens Alaska 511 (511.alaska.gov) in a new tab |
| Share card | *Share* on a drawn or saved line makes a 1080 x 1920 story image on the phone: the shaded map, the line, miles, feet up, estimated time, the app's name, and the map credits. The phone's own share sheet sends it, or save it as a file; the app posts nothing. No web address, danger rating, coordinates or place names are on it. You can type a name, switch place names on, or hide the exact line, which shows the area from further out without the track. Works without signal inside a saved area |
| Saved lines | Save a line or one place, on this phone only. Each time the app opens it checks them for up to six days against your limits: 8 in of new snow in 24 h, 30 mph gusts, clear sky, below freezing at the high point, danger no higher than Moderate. "Conditions look supportive" needs an official rating for the whole line, so it only appears for today and tomorrow. Other days say "Weather looks supportive". A DIY estimate can hold a day back, never carry it. A web page cannot alert you while it is closed |
| How it reads steep ground | It looks 50 m to each side across the slope. Both sides higher is a chute, priced as a boot pack straight up. Both sides lower is a rib, cheaper than an open face. A crest that is steep on both sides costs four times as much |

If a feed cannot be reached, the app shows invented data labelled **SAMPLE**.

## Route checks (`tests/routes.mjs`, real terrain)

| Route | Result |
|---|---|
| Tincan lot to top of Tincan | 2.7 mi, 2.0 on the ski trail |
| Highway at the pass to Sunburst | 4.7 mi, then up the ridge instead of the drainage below it (5.6 mi before 26 December 2026) |
| Eddie's lot to Eddie's ridge | 3.4 mi, 1.7 on the trail through the trees |
| Sunburst lot to Pastoral | 4.7 mi, up the drainage and over the shoulder |
| Sunburst lot to point 4,226 (Magnum side) | 3.9 mi |

End points were picked from the elevation data, because the open data has no points for Sunburst, Magnum or Eddies. No one has checked these lines on snow.

**Hatcher Pass, checked against a local skier's lines.** `tests/routes.mjs` keeps eleven of them and reports any that move by more than 10%.
- **On or close to the line:** The Pinnacle from the west and south, Souvenir Peak, Seth Holden Hut to Dnigi Hut, the hut routes, Government Peak, Marmot.
- **Needs a middle point:** Lost Couloir, Marmot Ridge by the southeast ridge, The Pinnacle from the east.
- **A line in a chute is not advice to go there.** The router does not read the snowpack.

Four more checks in Hatcher Pass and Thompson Pass follow mapped trails where they exist: Hatch Peak 1.0 mi, Marmot 1.4 mi, Gold Mint valley 7.4 mi, Girls Mountain 4.3 mi.

## Predictions in the avalanche centers' zones

**DIY, not a forecast.** *Now*, *+24 h* and *+48 h* on the map move the slider, so clouds, snow, wind and danger all show the same time. Where a center has a rating or a next-day outlook for that time, it is shown. Only where it has none does a DIY prediction fill in, until the end of the day two days after today (Alaska time), marked with a dashed outline, a lighter fill and the word DIY. *Now* is never filled in: without a current rating it stays gray.

- It starts from the center's latest rating (the highest elevation band) and holds that until it ends. After that the rules below apply: the snow and wind table, warmth, spring sun and the fade. Only weather after the rating ended counts, because the forecaster already knew the rest. With no rating in the last week it uses the weather alone.
- Weather is the Open-Meteo model at one point in the middle of each zone, at the 85th percentile of its ground height. A big zone such as Turnagain can differ a lot from end to end.
- A saved line can be held back by a prediction, never carried by one.

**Checked against real ratings** (`tools/predict-check.mjs`, Tincan and Independence Mine since November 2025). Station readings stood in for a perfect weather forecast, so the real thing will do worse.

| | Same level | Within one | Lower | Higher | "No change" would match |
|---|---|---|---|---|---|
| Turnagain, a day ahead, 164 days | 70% | 99% | 18% | 13% | 68% |
| Turnagain, two days ahead, 164 days | 42% | 99% | 51% | 7% | 49% |
| Hatcher, a day ahead, 63 days | 70% | 100% | 13% | 17% | 68% |
| Hatcher, two days ahead, 42 days | 57% | 100% | 24% | 19% | 52% |

A day ahead it is barely better than assuming no change: of the 35 days when a center raised its rating, it saw 7 coming. Two days ahead it reads low about half the time at Turnagain, mostly because Moderate and Considerable fade sooner in these rules than in the centers' ratings.

## DIY areas

DIY danger, in the circles too, stops at the end of the day two days after today, Alaska time.

The app always opens zoomed out on every area: the avalanche centers' zones and the DIY areas together.

**A personal rule of thumb, not an avalanche forecast.** It counts new snow, wind and warmth. It knows nothing about buried weak layers. It is on when the app opens. Turn all DIY danger off under *DIY* at the bottom of the map; the choice stays on that phone. Each station then has a dot, a **dashed** ring and a light fill in the same danger colors as the official zones, following the slider: the highest level on any aspect, gray without a rating. Where a ring overlaps an official zone, only the zone's color shows.

| Station | Height | Wind sensor | To the nearest official zone |
|---|---|---|---|
| Moraine | 2,010 ft | yes | 16 mi |
| Snowbird Glacier | 4,990 ft | yes | 2.4 mi |
| Esther Island | 50 ft | yes | 24 mi |
| Cooper Lake | 1,150 ft | no | 0.8 mi |
| Exit Glacier | 360 ft | yes | 1.1 mi |
| Nuka Glacier | 1,230 ft | yes | 50 mi |
| Wolverine Glacier (USGS 15236895) | 3,247 ft | yes | whole circle is outside |
| Grandview (NRCS 956) | 1,070 ft | no | **inside** Turnagain; 61% of the circle is official |
| Portage and Whittier (NWS PATO, WRTA2, WHLA2) | 95, 115 and 56 ft | yes | 31% of the circle is official |

The last three were added on 24 December 2026. Wolverine and Portage have no snow-depth sensor: their gauges weigh rain and snow.

**Snow line.** It snows at up to +1 °C (33.8 °F), typical for Southcentral. For each hour the app works out the height where it is that warm: from the station's own thermometer and the usual cooling with height (about 3.6 °F per 1,000 ft), or from the weather model for forecast hours. Ten times the water counts as new snow in hours when that line is below the highest ground in the circle, at every station. The card says where it snowed and where it rained. Rain on existing snow is shown but does not raise the rating.

**Portage and Whittier** is one area from three stations: snow and temperature from the Portage Lake gauge, the only working one near the lake, and the strongest gust from any of the three. The card names the station behind each number. The point and circle sit in the middle of the three. Its snow line uses all three thermometers plus four higher ones 10 to 15 miles off: Grandview, Mt. Alyeska, Turnagain Pass and Tincan (1,070 to 3,370 ft). The aim was wind from an alpine peak within 5 miles of the gauge, but none works there: the nearest are Tincan (3,370 ft, 10.2 miles) and Sunburst (3,799 ft, 11.8 miles). Ridge wind therefore comes from the model. If the gauge cannot be read, snow comes from the model too.


Rating from the last 24 hours (`js/diy-rules.js`):

| Wind | None (under 1 in) | 1 to 6 in | 6 to 10 in | 10 to 16 in | 16 in or more |
|---|---|---|---|---|---|
| Under 25 mph | Low | Moderate | Moderate | Considerable | High |
| 25 to 35 | Moderate | Moderate | Considerable | Considerable | High |
| 35 to 50 | Considerable | Considerable | Considerable | High | High |
| 50 or more | Considerable | Considerable | High | High | High |

- **Sensor noise is not snow.** Water counts only when it rises above the highest reading of the 24 hours before. Before 25 December 2026 every small rise was added up, so on 317 of 617 calm station-days last winter (net gain under half an inch) the stations read an inch of new snow or more; now 11. On storm days 97% of the snow is still counted. One inch of depth alone, or 0.1 in of water alone, does not count either: it takes two steps, or both sensors.
- Up one level at 3 °C or warmer, or at 0 °C or warmer with wind of 35 mph and 6 in of new snow together. From March 1 to October 1, south and southwest go up one more on days forecast to reach freezing.
- **Fade.** Low to High score 1 to 4. A Considerable or High day keeps 84.5% of its score each day after, halves rounding up. Moderate holds through one quiet day and is Low on the second; after three or more days in a row with new snow it holds longer, one day for each day after the first. The card shows the higher of the grid now and what is left. Extreme (from the warmth step) fades the same way. The last eight days are replayed to get there, so older storms do not count.

| Storm, then quiet days | Storm day | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|---|
| 16 in, calm or 50 mph | High | Cons | Cons | Mod | Mod | Mod | Low |
| 12 in calm; 3 in at 40 mph; no snow at 55 mph | Cons | Cons | Mod | Mod | Mod | Low | Low |
| 3 in, calm | Mod | Mod | Low | Low | Low | Low | Low |
| 3 in a day for three days, calm | Mod | Mod | Mod | Mod | Mod | Low | Low |
| 16 in and 50 mph, then 40 mph on day 3 | High | Cons | Cons | Cons | Cons | Mod | Mod |

- Inputs are the higher of the station and the weather model. Station wind is the **gust**: sheltered sensors read far below the ridge. Station snow is the larger of the rise in depth and ten times the rise in water. Model wind is at about 4,800 ft. Temperatures are moved to ridge height.
- Tap a station's dot, ring or name to open its card.
- An official zone always wins inside a circle.
- If the station is over 6 hours stale, has gaps or cannot be read, the rating comes from the model alone and says so. If the model cannot be read, it comes from the station alone, for the current time only; a station alone never gives Low, and Cooper Lake and Grandview, without wind sensors, give nothing. With neither source, or without the official zone map, there is **no rating**, with the reason and a Try again button.
- The circles are 3 miles in radius (4 before 25 December 2026). Ridge, middle and top heights are measured inside each circle. Full ground data still reaches 15 miles around the first six stations, and covers the other three circles.

**Checked against real ratings** (`tools/diy-check.mjs`, stations only, no model, Tincan and Independence Mine against 256 rated days since November 2025):

| | Same level | Within one | DIY lower | Two or more lower | DIY higher |
|---|---|---|---|---|---|
| Turnagain, 169 days | 37% | 98% | 53% | 2% | 9% |
| Hatcher, 88 days | 61% | 100% | 19% | 0% | 19% |

**It still runs low.** The rules before 25 December 2026 read two or more levels lower on 18% of Turnagain days; now 2%. On the 16 days Turnagain was rated High, these rules say Considerable on 12, High on 3 and Extreme on 1. Most misses are quiet days shown as Low. Moderate may fade too soon for Turnagain: on all 15 checked days shown as Low within three days of a Moderate, the center still said Moderate or Considerable (25 days before Moderate was held a day longer). Persistent weak layers and wind the sensors miss are the likely reasons. In the app the model wind should lift it somewhat; that has not been measured.

**Past three days** on each card are worked out again from the same readings and model with today's rules, at noon. They are not what the app showed then. They need no extra download.

**Opening.** The danger areas draw before the terrain: official outlines and ratings from the last visit at once, marked "Saved" with their time, then the live ones; an expired rating is gray. Each DIY area is colored as soon as its own station and the model are in. Clouds, snow and wind load after that, and all start switched off.

**Clouds layer.** Cloud is drawn from the forecast's total cover, which does not say how thick a cloud is. Snow marks go by water in three hours: dots from about 0.3 mm, blue at 1.5, teal lines at 2 to 3, nearly solid at 5, green from 7. Rain is what is left of the precipitation after the snow; its strokes never close up or change color. The brown ground and stronger danger colors last only while the layer is on.

## Test status (25 December 2026 UTC)

- 78 unit tests pass (`npm test`). Browser checks at phone size pass (`tests/browser.mjs`, `tests/scenarios.mjs`).
- avalanche.org: **tested live** in the browser for all six areas (Turnagain, Summit Lake, Seward, Chugach State Park, Hatcher, Thompson). Summit Lake, Seward and Chugach State Park get ratings by elevation on forecast days, less often than Turnagain. When a center publishes only a written summary, the app shows a level only if the text states one, marked "(from text)". On 23 December 2026, 1 of 54 Alaska summaries did, so most show "Summary, no rating". The elevation cutoffs for Seward and Chugach State Park are assumed to match Turnagain's.
- Open-Meteo: the cloud, snow, wind and five-model requests, including the 323-point one, are **untested live**. The shared address used for building was over the free daily limit, so they were tested with made-up answers in the documented format. If weather says SAMPLE on your phone, that fetch is failing.
- DIY areas: station readings and official zone outlines **tested live** in the browser; the model half is untested live, like all Open-Meteo data here. Needs `NODE_USE_ENV_PROXY=1` for `tools/diy-check.mjs` behind a proxy.
- This version has only been checked in desktop Chromium emulating a phone.

## Known limits

- **Portage** history reaches back about four days and the Whittier side less, not eight: the weather service sends at most 500 readings a call. Older hours use the model alone.
- **Exit Glacier's** snow sensor misses about one hour in six, so that area will sometimes have no rating.
- **Nuka Glacier** lies outside the fine weather grid: snow, wind and cloud layers there come from points about 35 miles apart. Its DIY estimate uses its own point.
- A straight dark line on the Harding Icefield near Exit Glacier is a survey join in the USGS data itself.
- **Revelstoke slope angles are coarser than Alaska's.** Real lidar (Canada's 1 m mosaic) covers about 3% of the circle, around town and the resort. The rest mixes 70% Copernicus GLO-30 (30 m satellite heights, tree height taken off) with 30% Canada's CDEM (about 16 m, whole-meter heights), which did best of the mixes tried. Measured against the lidar at five places: of open ground that is truly 30° or steeper it shows 89% as such, in thick forest 73%, and 91% of all ground of 35° or steeper shows as 30° or more. The mix was fitted on the same lidar, so other ground may do a little worse. Canada's newer MRDEM was not used: away from lidar it is smoothed and shows about a tenth less steep ground.
- **Revelstoke closures are not mapped.** National park boundaries are drawn. The Rogers Pass winter permit areas were not found as open data, so they are left out, and so are resort, heli and cat skiing and private land limits.
- **Avalanche forecasts do not cover the whole area.** Between forecast zones the app says "No avalanche forecast here".
- **Hatcher Pass** publishes a conditions summary with no danger rating, so the app shows "No danger rating". **Thompson Pass** uses the Valdez center's Intermountain zone, which is not forecast every day.
- **Thompson Pass has only two named trails** in OpenStreetMap. Elsewhere the router finds its own way.
- "Slopes above" is a screen: 30° to 60° ground facing the line, 20° or more up from it, within about a mile. It is not a runout model and can miss or over-call.
- **Elevation fixes.** The AWS tiles have false cliffs, join lines and patched holes, inside which real steep slopes look gentle. Every one of the 10,624 slope tiles in the detailed area was compared with USGS data and 3,986 were replaced (`tools/data/mkdem.py`). Smaller faults remain in places (join lines under about 13 ft, small patches), and thin lines can still show in the gray relief. Further out nothing was checked.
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

Elevation: AWS Terrain Tiles (USGS 3DEP and others). Roads, trails and most peaks: © OpenStreetMap contributors (ODbL) through Overture Maps. Tincan Peak height: USGS GNIS. Danger: avalanche.org with the Chugach, Hatcher Pass and Valdez avalanche centers. Trees: Meta and World Resources Institute canopy height (CC BY 4.0). Contours: maplibre-contour (BSD-3-Clause). Revelstoke elevation: Copernicus GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA, all rights reserved; HRDEM lidar mosaic and CDEM, contain information licensed under the Open Government Licence - Canada. Weather: Open-Meteo (CC BY 4.0, free tier is non-commercial). MapLibre GL JS: BSD-3-Clause.

# Estimate for the full build

**Bottom line: roughly $140 to $285 in model usage at list price, and 7 to 13 hours of agent time, for Tier 1, Tier 2 and the personal build together.** Your review and field testing come on top and will probably take longer than the building.

Scope comes from your "Ski touring route finder mockup". One *pilot unit* is this whole pilot: 61,000 output tokens, 13 minutes, $4.60.

| Row | Screens | Pilot units | Output tokens | Agent time | List price |
|---|---|---:|---:|---:|---:|
| Tier 1, minimum launch | 8 | 8.7 | 0.8 to 1.6 M | 3 to 6 h | $60 to $120 |
| Tier 2, recommended | 5 | 5.4 | 0.5 to 1.0 M | 2 to 3.5 h | $37 to $75 |
| Personal build (saved lines, alerts) | 5 | 6.4 | 0.6 to 1.2 M | 2 to 4 h | $44 to $88 |
| **All three** | 18 | 20.5 | 1.9 to 3.8 M | 7 to 13 h | $141 to $283 |

The range is 1.5 to 3 times the raw units. The pilot had no review rounds, no real-phone testing and no users, and a real build has all three.

**How solid is this?** The pilot unit is measured. The units per screen below are my judgement from reading the mockup's screen list, not measurements. They add up to about 20 pilots, which agrees with your 5% figure, but I knew that figure when I set them. One data point cannot prove a trend.

## Units by screen

- **Tier 1 (8.7):** map home remainder 0.8, layers 0.4, forecast detail 0.8, route check 0.8, terrain flags 1.5, timeline 0.6, saved and offline maps 2.0, onboarding 0.3, wider region and hardening 1.5
- **Tier 2 (5.4):** route library 1.2, point weather 1.0, observations 0.8, trip sharing 1.0, huts 0.6, integration 0.8
- **Personal (6.4):** objective setup 1.0, day-by-day outlook 1.0, alerts 2.0, alert settings 0.4, risk limits 0.5, accounts and storage 1.5

The personal build can go directly on top of this pilot, without Tier 1. If Tier 1 comes first, saved lines overlap and save about 1 unit.

## Round 2 check

One round of phone feedback cost about 65% of the original pilot ($3.00 on top of $4.60). That fits the 1.5 to 3 times range above, so the totals stay as they are. Expect more than one such round per tier.

## Round 3 check: the estimate was too high

Round 3 built most of Tier 1 (all but saved and offline maps) for about **$5.30**. Those screens were estimated at 6.7 units, or $46 to $92 with review rounds. Even without that margin ($31), the actual was about a sixth.

Why: the pilot unit included one-time setup, and my units per screen were guesses that ran high. What the $5.30 leaves out: your review, a real-phone check of this version, and fixes after skiing with it. I would now expect Tier 2 and the personal build to land **well under** the table above, but I would not quote a new figure until your feedback on this round is in.

**Size of the bigger area (round 5):** one continuous area of about 150 by 105 miles takes 140 MB on the site, up from 19 MB for three separate boxes. Two thirds is corrected elevation: 18% of the free tiles there had false cliffs or join lines. A phone fetches only what it shows. Hosting stays $0, but GitHub Pages asks sites to stay under 1 GB, so a few more areas this size would need other storage. **Round 8:** adding the south to Seward and a stricter elevation check brought it to 246 MB; 36% of the free tiles have now been replaced. **Round 11:** six DIY circles took it to 290 MB.

## What does not scale from the pilot

| Item | Why it breaks the trend | Cost |
|---|---|---|
| Backend for saved lines and alerts | The pilot has none. Alerts need a scheduled job, a database, logins and push delivery, plus upkeep every month after launch. Saved lines alone can live on the phone for $0 | $0 to start on Cloudflare's free tier, then $5 a month minimum |
| Weather, commercial use | Open-Meteo's free tier is non-commercial. Ads, subscriptions or a paid app need a plan | Conflicting sources: $29 a month (2023 post) or from €99 a month (2026 post). Check open-meteo.com/en/pricing |
| Weather, volume | A phone's first look counts as up to 448 calls an hour (323 points for the area, 125 for the region around it), about 18 more with DIY areas on, against roughly 10,000 a day. That limit is per internet address, so phones are fine, but one alert server is not unless it shares results | $0 with caching |
| Hosting | GitHub Pages has a soft limit of 100 GB a month and does not allow running a commercial service. Cloudflare serves static files free and unmetered | $0 |
| Base map beyond Turnagain | Creeks, trails and names for the whole test area are about 17 MB of plain files, cut into tiles. A state or country needs a tiled map file, which can be built free from OpenStreetMap and stored on Cloudflare R2 | $0 to a few dollars a month at small scale. A hosted map service would charge by use |
| Tree cover beyond Turnagain | 30 MB here, cut into tiles, prepared from 10 GB of source data. Grows with area | Processing time, then storage as above |
| Trail gaps | Popular ski lines are often not in OpenStreetMap. Someone has to add them | Your time, or users' |
| Elevation tiles | Free public bucket with no uptime promise, and wrong in places: 3,311 of 9,152 tiles had to be replaced here. Every new area needs that check. Offline maps at scale should use our own copy | $0 now, a few dollars a month later |
| App stores | Only if you want a store listing. The web app needs none | Google $25 once, Apple $99 a year, plus a cut of sales (Apple 15% under its small business program) |
| Avalanche detail | Elevation bands and problems turned out to be in the public feed and are built. Observations are not public. The centers' terms ask that nothing change the forecast's meaning | A conversation, not code |
| Safety and liability | Route suggestions in avalanche terrain need expert review, clear terms and probably insurance before strangers use them | Quote needed |
| Field checking | Someone has to ski the lines and compare. It grows with each region | Your time |

## Recommendation

Build the personal row next, for yourself, on top of this pilot. Start with saved lines on the phone (no backend), then add alerts. It costs less than Tier 1, tests the hardest new piece (alerts), and stays inside every free tier while non-commercial. Log it the same way: a second data point will tighten this estimate more than any further analysis.

Prices checked 22 December 2026: [Claude](https://platform.claude.com/docs/en/about-claude/pricing), [Open-Meteo](https://open-meteo.com/en/pricing), [Open-Meteo 2023 post](https://openmeteo.substack.com/p/api-subscriptions-for-commercial), [Cloudflare](https://developers.cloudflare.com/workers/platform/pricing/), [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), [Apple](https://www.apple.com/newsroom/2020/11/apple-announces-app-store-small-business-program/).

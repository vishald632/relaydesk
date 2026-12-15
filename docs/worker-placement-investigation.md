# Worker placement investigation — December 15, 2026

Production remains Dashboard 2.5.47 / Native Agent 2.6.15. This investigation changes placement in the existing isolated `review` preview only. No production code, placement, database, bindings, secrets, accounts or devices are changed.

## Observations

- Production Worker placement is **Default**. Production D1 is **Asia Pacific**, with no jurisdiction restriction and read replication disabled.
- The D1 dashboard showed about **0.27 ms median query execution**, while the user's latest connection report measured roughly **180–210 ms around each binding call**. These measurements cover different intervals; their difference suggests routing/service overhead, but does not identify a precise cause or the database's city.
- The isolated preview uses a separate Asia Pacific D1 database with replication disabled. The preview is `review-relaydesk-preview-3c7bd3fb.vishald632.workers.dev`; its parent Worker's empty production slot is not used for this test.
- Smart Placement was saved for that named preview. Initial requests still reported `cf-placement: local-LAX`. This identifies the test request's execution location under the documented header semantics; it does not locate the user's PC or production requests.
- A regional candidate, `aws:ap-southeast-1`, was attempted in preview. Cloudflare's dashboard returned “An unknown error occurred. Please try again.” twice. The unsaved candidate was discarded, leaving the successfully saved Smart setting. No targeted-placement result exists.

## Measurements

`scripts/benchmark-placement.mjs` issues paired public GET requests against the isolated preview only. `/join` is a page without database reads; `/pricing` reads the public catalog and trial configuration. It alternates their request order, records first requests separately, and calculates repeat percentiles after excluding sample zero. A new process's first HTTP request includes client connection initialization and must not be described as a cold video connection or Worker cold start.

Initial paired samples, 12 requests per path per run:

| Phase | /join repeat median | /pricing repeat median | Observed placement |
| --- | ---: | ---: | --- |
| Default | 79 ms | 420 ms | No placement header |
| Smart, initial | 80 ms | 413 ms | local-LAX |
| Smart, follow-up | 81 ms | 417 ms | local-LAX |
| Smart, content/cache verification | 77 ms | 425 ms | local-LAX |
| Smart, final after the 15-minute analysis window | 80 ms | 415 ms | local-LAX |

Every request above returned HTTP 200. The verification sample returned `cache-control: no-store`, no cache-hit status, and stable response body hashes. These sequential public-page samples are a narrow routing check, not a matched authenticated startup benchmark and not proof that Smart Placement will never improve this application. The final sample completed more than 15 minutes after Smart was saved and still did not relocate. Across all recorded runs, 280 public requests returned HTTP 200. Spaced warmup runs are included in the operations JSON; their connection-idle effects are not used as the baseline speed comparison.

## Decision and rollback

**Result: no meaningful benefit demonstrated; production remains Default.** The comparable final database-backed median was 415 ms versus 420 ms before, with ordinary-page medians 80 ms versus 79 ms. These differences are consistent with the variation in earlier samples.

Do not promote placement to production until requests actually demonstrate a repeatable benefit. Smart Placement can require up to 15 minutes and traffic from multiple locations. The cloud test traffic observed here enters at LAX; the user's normal network is a separate test location. Smart only considers locations where the Worker has previously run. Insufficient invocations or regional coverage is a possible limitation, not a confirmed API status in this investigation.

After collecting traffic from the user's normal network, rerun the paired samples and inspect `cf-placement`. If the Worker relocates, compare database-backed and ordinary page latency; then test authenticated bootstrap, cold/repeat screen connection, mouse/keyboard, clipboard and file transfer. Moving this bundled Worker can also affect ordinary pages and assets, so a faster database path alone is insufficient for a broad production claim.

Preview rollback: select **relaydesk-preview-3c7bd3fb → review → Settings → Placement → Default → Deploy**. Do not change the production Worker or the preview parent slot. Restore only placement; retain the preview database and keys.

Read replicas are not enabled as a shortcut. Authentication and permission revocation require current authority checks; adopting replicas needs a deliberate Sessions API consistency design and separate testing. No database relocation is attempted.

## Reproduce

```sh
node scripts/benchmark-placement.mjs default /tmp/placement-default.json 12
# Change only the named preview's Placement setting in Cloudflare.
node scripts/benchmark-placement.mjs smart /tmp/placement-smart.json 12
# Optional bounded analysis-window sampling: 20 pairs, 10 seconds between pairs.
node scripts/benchmark-placement.mjs smart /tmp/placement-window.json 20 10000
```

The script has a fixed preview origin, does not accept credentials or a production target, follows no redirects, and caps request count and spacing. Validation: Node syntax check, successful live public samples, and invalid-phase rejection before any request. Application tests are not rerun because no application code or release build changes.

Primary references checked during the investigation:

- https://developers.cloudflare.com/workers/configuration/placement/
- https://developers.cloudflare.com/d1/configuration/data-location/
- https://developers.cloudflare.com/d1/best-practices/read-replication/

## Follow-up after user preview visits

The user confirmed normal-browser visits. On the subsequent cloud sample, all 24 requests succeeded and still reported `local-LAX`; `/pricing` repeat median was 445 ms and `/join` 78 ms. No repeatable improvement was demonstrated. These results do not measure the user's own browser route or timing.

The named review preview was restored to **Default** on December 15, 2026 at 08:32:26 UTC (preview version prefix `9d21762f`, Ready). Six post-rollback public requests succeeded without a placement header; this is a smoke check, not a statistically useful speed comparison. Production remains Default and was not changed. The Smart trial is now closed. See `docs/operations/worker-placement-followup-2026-12-15.json` for raw results.

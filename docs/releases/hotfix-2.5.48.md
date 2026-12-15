# Dashboard 2.5.48 — screen selection and monitor controls

The cleaned-up viewer moved `monitorSelect` into Display settings and hid the alternate selector that applied changes immediately. The visible select only synchronized its duplicate; switching required a separate Apply monitor button. The default compact statistics mode also hid the screen buttons, making it difficult to select another screen or return to the first one.

Selecting a screen now applies immediately. The redundant Apply monitor button is hidden, the Display panel explains automatic selection, and multi-screen buttons stay available independently of statistics visibility. Buttons show stable Screen numbers, primary-display labels, native-resolution details, pressed state and keyboard focus. Single-screen sessions omit the strip. Thumbnail canvases have bounded CSS dimensions so their intrinsic 144×90 drawing size cannot stretch the screen controls. Light theme uses the existing panel/text tokens.

The browser serializes monitor requests and keeps the latest requested selection. A return to screen 1 while screen 2 is pending is sent after screen 2 is accepted, instead of being ignored or racing another request. Only accepted selections are remembered. Failure restores the previous selection and reports the actual error; late results for another device or closed connection do not overwrite the current viewer. All monitor controls synchronize their selected state. Existing snapshot quality reapplication remains supported.

No backend authorization, subscription, control ownership, browser transport, ICE, capture protocol or native installer change is included. Screen switching still requires the session's control lease and retains the current publication/generation. Native Agent remains 2.6.15.

`test-monitor-selection.mjs` executes the shipped visible select handler and tests immediate switching, repeated 1→2→1, a queued return during a pending request, accepted-only persistence, error rollback, late-result isolation and unchanged-monitor snapshot quality changes. `test-monitor-selection-api.mjs` checks repeated switches against the Worker and SQLite fixture, agreement with agent state/device selection, retained publication/generation, invalid-monitor rejection and a second viewer's inability to change the shared publication.

Full project/release checks and deployment verification are recorded separately. The cloud browser could not reach the local fixture server, so no claim of physical Windows dual-monitor or mobile browser verification is made. After deployment, test both the screen buttons and Display → Screen selector on a real two-monitor host: 1→2→1, a quick return during switching, portrait/landscape layout, and mouse alignment on each screen.

Deployment must preserve production variables, secrets, placement, bindings, schedules, data and agent releases. No database migration is needed.

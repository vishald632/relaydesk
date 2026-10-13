# RelayDesk Dashboard 2.0

Updated on 8 October 2026. Dashboard version: **2.0.0**.
Compatible installed native agent: **2.5.5**. This release does not change
the native executables, MSI, capture engine, or operating-system privileges.

## What changed

The administration interface now renders through React and TypeScript at
`/admin`. The old `/console` address redirects there and preserves its query.
The established session engine runs inside stable React feature boundaries;
fleet refreshes do not replace video elements or reset retained form editors.

- A consistent graphite/violet layout with shared buttons, status badges,
  keyboard focus states, real fleet counts, and no synthetic activity graphs.
- Search by device, hostname, platform, version, and group. Filter by status,
  attention, or authorized group. Device rows are paged in groups of 25.
- Select a computer for a compact details drawer; double-click or use Connect
  to open the dedicated viewer. Disabled devices remain recoverable.
- Seven workspaces: Devices, Live support, Recordings, Diagnostics,
  Automation, Security, and Audit history.
- Viewer toolbar controls remain together, including monitors, input, files,
  privacy, background operations, recording, fullscreen, and Show/Hide stats.
- Mobile layouts retain an accessible Close control, use the visual viewport
  when the phone keyboard opens, and provide portrait/landscape toolbar layouts.
  Mobile View also opens connection details. Navigation has Close and Escape.

## Connection history

Diagnostics and the selected-device drawer show the newest 100 authorized
events from the last seven days (15 in compact view). Events include connection
requests, playable video, transport interruptions, profile adaptation,
reconnect attempts, publisher restart requests, and agent-reported publisher
transitions. Warning/error filtering and individual event details are available.
Device diagnostic downloads include the newest 30 connection events.

Browser observations are explicitly labeled as browser reports; they are not
proof of a root cause. The event endpoint cannot authorize operations or forge
an agent report. It accepts known event codes and bounded numeric fields only,
coalesces repeated callbacks, limits reporting, and ignores arbitrary messages,
SDP, tokens, and supplied source labels. Telemetry failures do not tear down video.

Migration `drizzle/0012_connection_events.sql` adds this history without
rewriting previous migrations.

## Recording use and recovery

1. Open **Recordings → Recording policy** as an administrator. Enable recording
   and configure retention, technician reasons, maximum duration, and whether
   administrators may play/download content.
2. Open a remote viewer, select **Tools**, enter the recording reason, and
   select **Start recording**. The indicator remains visible while recording.
3. Stop recording and wait for **Saved**. Upload progress appears in the viewer;
   the dashboard distinguishes Recording, Uploading, Saved, Failed, and Expired.
4. If upload fails, keep that viewer open and select **Retry upload**. The
   original captured blob and recording ID are retained for retry. When the
   configured download policy permits, **Save local copy** is also available.
5. In Recordings, an authorized administrator can play/download saved content
   when the policy permits. Playback supports byte ranges and browser-supported
   WebM/MP4. Retention and content access are enforced on the server.

Recordings remain browser-side and are stored through the configured BUCKET
binding after upload succeeds. This is not continuous server-side recording.
The existing **75 MiB** upload limit still applies. The browser stops at a
68 MiB soft limit or the policy duration, whichever occurs first. A failed
upload remains in that browser tab's memory, not persistent browser storage;
closing it can lose unsaved bytes. Failed-record metadata cannot overwrite a
successful Saved state. Restarting an upload that already succeeded is idempotent.

## Verification

`npm run check` runs TypeScript, production builds, React rendering/control
compatibility checks, SQLite-backed API tests, recording-client behavior tests,
viewer recovery regressions, simulated legacy capture tests, native source
validation, and native release gates.

The React checks verify both page shapes, unique IDs, 190 retained controller
references, select values, HTML escaping, and all workspace navigation. API
tests cover permission scopes, event sanitization/coalescing/retention,
recording retry/completion, late-failure protection, policy enforcement, and
range playback. Viewer behavior tests preserve recovery grace and control
ownership. These checks do not replace real browser/device testing.

## Test on your installation

- Reload `/admin`; confirm **Dashboard 2.0** at the bottom of navigation.
- Search/filter devices, select details, connect, and use browser Back/Forward.
- In the viewer, test Show/Hide stats and toolbar controls.
- Temporarily interrupt your network, reconnect, then check Diagnostics.
- Record a short session, stop, wait for Saved, and test allowed playback.
- Test a recording upload interruption while keeping the viewer open, then retry.
- On iPhone, verify portrait, landscape, keyboard appearance, Close, trackpad
  movement, and two-finger scroll on the actual phone.

Real iPhone rendering/touch tests and Windows streaming/endurance tests remain
required. This dashboard release does not certify a zero-copy GPU encoding path,
hardware encoder selection, pre-login capture, or delivered 30–60 FPS.

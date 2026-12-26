# Dashboard 2.5.50 / Native Agent 2.6.16 — monitor switching

The accepted screen selection now wakes the agent immediately through the existing signal hub. Three durable writes (stream selection, compatible device selection and audit) share one database batch. Conditional updates reject a stale stream instead of overwriting it. Existing publisher generation and transport remain active.

Agent 2.6.16 retains at most two DXGI output resources on one capture loop. Returning to a recent screen reuses its output. Inactive outputs have no capture loop or retained desktop pixels. Every selection discards the old frame; callbacks from an older selection cannot publish it. GPU resource loss invalidates the affected cache entry; unsupported outputs retain the existing Windows Graphics Capture fallback. Stop disposes the cache. Input coordinates follow the synchronized monitor immediately rather than waiting for the controller heartbeat.

The optional agent acknowledgement identifies generation, monitor and selection revision. It is sent only after a fresh capture frame has been submitted to the encoder. The browser separately observes its next rendered frame after that acknowledgement. This is not an end-to-end pixel identity guarantee: RTP frames do not carry a monitor identifier. Older agents show request acceptance without falsely claiming capture confirmation. Delayed acknowledgements are retryable. Timings are bounded to the latest 30 entries in window.relaydeskMonitorTimings.

Validation: monitor-selection VM and SQLite API checks cover rapid 1→2→1, stale revisions, early signal/HTTP races, viewer replacement, control ownership, invalid monitors and retry timeouts. Windows policy tests cover bounded output reuse, failed initialization, eviction and disposal. Windows compilation/installer CI and physical dual-monitor latency measurements are required before releasing the new agent. No production speed measurements are claimed from the automated fixtures. The current published MSI must remain unchanged until that release is verified.

## Interpreting switch times

The timer starts when the viewer selects a screen. If another selection is pending, `queueMs` includes time spent waiting for that request to finish. The acceptance, capture and next-frame times all use the same start, so do not add them together. Repeated clicks on the same queued screen keep the original start time. A browser without frame callbacks records the available stages and leaves the frame time unset.

In the deterministic queue test the return click waits 400 ms before dispatch, then 150 ms for the browser frame. This reports 550 ms in total. These values describe a simulated clock and do not predict speed on hardware.

## Hardware verification

Use two authorized test displays with large, different labels. On an unchanged network compare the previous release with this candidate. Run at least 30 changes per setup, including rapid 1 → 2 → 1 returns, mixed resolutions and a disconnected display. Record failures separately and report median and 95th-percentile delays from selection to the correct visible label. Confirm that input aligns with the visible display. A mismatched screen or click is a release blocker.

Keep the existing production installer until the signed Windows package and hardware checks are verified. For a dashboard rollback, restore 2.5.49 and retain account, device and credential data. No database migration is required.

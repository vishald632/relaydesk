# Dashboard 2.5.50 / Native Agent 2.6.16 — monitor switching

The accepted screen selection now wakes the agent immediately through the existing signal hub. Three durable writes (stream selection, compatible device selection and audit) share one database batch. Conditional updates reject a stale stream instead of overwriting it. Existing publisher generation and transport remain active.

Agent 2.6.16 retains at most two DXGI output resources on one capture loop. Returning to a recent screen reuses its output. Inactive outputs have no capture loop or retained desktop pixels. Every selection discards the old frame; callbacks from an older selection cannot publish it. GPU resource loss invalidates the affected cache entry; unsupported outputs retain the existing Windows Graphics Capture fallback. Stop disposes the cache. Input coordinates follow the synchronized monitor immediately rather than waiting for the controller heartbeat.

The optional agent acknowledgement identifies generation, monitor and selection revision. It is sent only after a fresh capture frame has been submitted to the encoder. The browser separately observes its next rendered frame after that acknowledgement. This is not an end-to-end pixel identity guarantee: RTP frames do not carry a monitor identifier. Older agents show request acceptance without falsely claiming capture confirmation. Delayed acknowledgements are retryable. Timings are bounded to the latest 30 entries in window.relaydeskMonitorTimings.

Validation: monitor-selection VM and SQLite API checks cover rapid 1→2→1, stale revisions, early signal/HTTP races, viewer replacement, control ownership, invalid monitors and retry timeouts. Windows policy tests cover bounded output reuse, failed initialization, eviction and disposal. Windows compilation/installer CI and physical dual-monitor latency measurements are required before releasing the new agent. No production speed measurements are claimed from the automated fixtures. The current published MSI must remain unchanged until that release is verified.

Rollback: restore dashboard 2.5.49; do not reset accounts, devices or credentials. This change requires no SQL migration.

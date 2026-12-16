# Dashboard 2.5.45 — fewer database round trips on Connect

Builds on 2.5.44, retaining queued-command authorization, bounded uploads and rollback reporting. Native Agent stays 2.6.15. No migration or installer update is needed.

Control lease reads now filter expiry without deleting expired rows across all devices. There is at most one lease row per device, and acquisition atomically replaces expired ownership. The Connect request reuses its initial lease snapshot for the precheck; the guarded UPSERT remains authoritative. UPSERT RETURNING supplies the acquired row in the same database call. If another session wins, the loser reads the current owner and cannot claim control. Administrator force takeover remains explicit.

Viewer ownership and capacity are read together. The existing conditional INSERT still atomically enforces account-based limits and viewer identity. An inactive stream reuses its already-read generation; the conditional generation update still handles simultaneous starts. Existing active/restart paths refresh state when they change it.

Selected-monitor settings, compatibility stream-stop command and the company-scoped realtime.started audit now commit in one awaited database batch. None of these writes is deferred beyond the request. The device's validated workspace supplies audit scope.

SQLite-backed comparison against the unchanged 2.5.44 Worker measured first-start database round trips falling from 25 to 15, and active attachment from 18 to 12. At a simulated 20 ms per binding call, first-start request time was about 518 ms before and 314 ms after in the initial run. These are artificial-latency measurements, not production startup times or a guarantee of time to first video. Subscribe, answer, startup-state and keepalive budgets do not increase.

Regression coverage includes a competing controller inserted between the initial read and guarded acquisition, administrator takeover, viewer limits/ownership, immediate role/device grant revocation, expired control, denied keepalive mutation, retained company audit and compatibility command. Full project checks and source/build verification apply before deployment. Native compile and physical Windows input are not simulated by these tests.

Production deployment must retain live bindings, secrets, signup flags and schedules. The previous release's cloud-browser video test did not receive a frame; the user subsequently confirmed connection in local Chrome. This release targets the measured Connect database overhead, not an unproven media transport diagnosis.

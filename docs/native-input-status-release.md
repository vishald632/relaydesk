# Dashboard 2.5.14 / Agent 2.6.14

The screenshot's execution-failure message means the agent returned `ok:false`, not that the browser missed an acknowledgement. Previously the same result represented a local pause, a capture transition, an exception from Windows input, or an exhausted execution budget. A screenshot alone cannot identify which occurred on the physical PC.

The agent now uses fixed result codes. A temporary capture transition or local consent prompt discards the rest of the batch and releases injected keys. The viewer keeps the authenticated socket/control lease and clipboard session, drops queued/new input for 750 ms and allows only fresh input afterwards. It does not replay missed clicks or keys. Local pause and Windows pointer rejection stop input with an actionable reason instead of automatic reconnect loops. Unexpected execution errors and execution-budget exhaustion retain bounded non-forced recovery.

Codes are allowlisted by the server; exception text and typed content are never forwarded. Authority, consent, capture readiness, execution deadlines and local restrictions remain enforced. Pointer errors retain a Windows error category; no secure desktop or UAC bypass is introduced. Existing clipboard permissions are unchanged.

Deploy dashboard 2.5.14 first, then upgrade the remote PC to Agent 2.6.14 using the accompanying controlled-test MSI wrapper. Keep the existing enrollment and do not uninstall first. Older agents keep the previous generic result behavior, so both updates are needed to distinguish the reported failure. Development signing is a controlled-test limitation; this is not an active production installer release. Physical Windows/network acceptance testing is still required.

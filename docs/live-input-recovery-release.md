# Dashboard 2.5.13: live input recovery

A delayed execution acknowledgement could be removed from server bookkeeping after two seconds when another batch arrived, before the browser's four-second acknowledgement timeout. Keep authenticated receipt records for ten seconds (maximum 128). The agent's one-second execution deadline and the browser's input age limits are unchanged; no input is replayed.

Transient queue, socket-send and remote execution failures now enter the existing non-forced recovery path. A failed reconnect remains eligible for the second attempt even when a health refresh reports control as available. Recovery status is no longer overwritten by the failure handler. Successful readiness, permission denial, another controller, closing the viewer or changing devices cancels pending recovery. At most two attempts are allowed per thirty-second window. Clipboard sync still requires explicit re-enabling after a disconnect.

Deploy this dashboard with the included Deploy-Live-Input.ps1. Existing Agent 2.6.13 stays installed. No native changes, schema migration or installer publication. Automated checks simulate late acknowledgements, a failed first reconnect, exhausted retries, thrown socket sends, permission denial and control changes. Real network interruptions and physical remote input remain acceptance checks.

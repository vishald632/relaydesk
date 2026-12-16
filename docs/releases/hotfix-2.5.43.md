# Dashboard 2.5.43: startup and relay recovery

This patch retains the six Dashboard 2.5.42 administration stages and Native Agent 2.6.15. It adds no database migration or installer publication.

Dashboard boot requests the authenticated security summary instead of downloading users, sessions, groups, assignments and security history before the first screen. Full administration requests still return their scoped lists. The summary reuses the authenticated policy when available and reads the subscription once.

Video recovery selects a TURN-only receiving peer after a confirmed failed media peer or media connection timeout, when authorized TURN servers are configured. The default connection still tries its normal path first. Relay recovery waits for gathering completion or its existing five-second bound so slower TCP/TLS relay candidates are not discarded after the first candidate. The policy applies only to the failing viewer. Authorization failures remain terminal; other viewers and the Windows publisher are not reset.

Behavioral checks cover recovery selection, shared ICE configuration isolation, STUN-only deployments, authorization denial and slower relay candidates. API checks cover the lightweight summary, deferred directory queries, unchanged full administration and unauthenticated denial.

The production report before this fix showed slow database round trips and a healthy publisher with failed browser media negotiation. Those observations do not prove a single cause. A successful physical Windows/browser screen and input test is still required after upload; simulated tests cannot establish production speed or connectivity.

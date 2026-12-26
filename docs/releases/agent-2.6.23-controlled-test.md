# RelayDesk 2.6.23 – controlled test candidate

This is a distinct native agent version based on the integrated Devices workspace on main. It is not approved for production or fleet rollout.

## Changes
- When DXGI starts a fresh capture selection but obtains no real frame within three seconds, try the existing Windows Graphics Capture backend. A static desktop with an existing frame is not a failure.
- Capture and peer initialization overlap. Don't create an external track until desktop pixels exist; after ICE connects, wait up to five seconds for actual desktop frame submission before advertising publisher readiness. Submission is not evidence that the remote viewer displayed a frame.
- If a capture backend or frame submission fails, the existing serialized recovery path reports the error and cleans up the allocated publication. No changes to authentication, monitor permission, local pause or approval, TURN, ICE negotiation, or release signing.

## Pilot acceptance
Run the development-signed artifact only on an authorized test Windows PC with the matching trusted test certificate and existing enrollment. Do not distribute to customers or disable Windows security. Obtain a production-signed release before customer distribution.
1. Confirm 2.6.23 installed, service running, and same device enrollment reports online.
2. Compare first-screen timing across five cold connections and five reconnects against the prior stable build; record the median and failures, not just the best case.
3. Verify both monitors, static screen, switching, keyboard/mouse, reconnect and local pause. Check Windows display sleep/lock behavior without circumventing a protected desktop.
4. Collect the agent's diagnostic log and viewer connection log from any failing attempt. Expected native startup markers: capture_frame_ready, transport_connected, first_frame_submitted, publisher_reported. A real displayed frame remains the acceptance criterion.
5. Test a separate Windows 10/11 device and the originally affected authorized device with the operator present; only then qualify an appropriately signed package and staged update. Existing customer agents remain unchanged.

Production readiness flags remain unchanged. A passing CI compilation or policy test does not establish actual Windows desktop/SFU compatibility or connection speed.

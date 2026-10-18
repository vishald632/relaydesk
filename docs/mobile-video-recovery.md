# Mobile video startup recovery — dashboard 2.5.25

The reported iPhone Chrome session completed signaling at 15.531 seconds but never recorded first-frame playback. View only followed by Acquire control works on the same phone. That report does not prove an autoplay, codec or network root cause.

## Changes

- Mobile direct Connect now starts the same read-only video path as View only, then requests control once after the first playing frame. The request uses `force:false` and normal server permission checks. Explicit View only never acquires automatically; denied or occupied control leaves video running with a manual Acquire control option. Desktop launch stays unchanged.
- Playback reasserts muted, inline properties and offers a real **Tap to display screen** action when playback is blocked or paused. The action runs `video.play()` within the tap and does not send a remote click or acquire control.
- A policy-blocked player preserves its connected peer for that action. A connected but undisplayed video without a policy rejection now reaches bounded subscriber recovery even when RTP reports decoded frames. Recovery tries the existing media-only path if a prepared transport never displayed video. Static screens that already displayed a frame remain healthy.
- The speed report adds bounded browser, viewport, player, track and inbound-video counters. It excludes SDP, ICE addresses, candidate URLs and credentials. Browser/platform strings are included; review the report before sharing it outside support.
- Existing native-stream identity and unmute handling are preserved. No native agent or schema change.

## Verification

`npm run check` includes regression coverage for launch intent, first-display control ordering, policy denial/resume, decoded-without-display recovery, stale callbacks and non-forcing permissions behavior.

The browser audit runs actual local two-peer WebRTC in Chromium, Firefox and WebKit with native and streamless video. Added mobile-viewport cases cover control acquisition after video and an injected NotAllowedError followed by a real resume-button click. This is browser compatibility testing, not physical iPhone testing or Cloudflare production media testing.

## Manual deployment and acceptance

Extract the verified release ZIP, then run the root `Deploy-Mobile-Video-Fix.ps1` in Windows PowerShell. It checks hashes and source, signs in, reads existing migration history through 0021, backs up D1, performs a dry run, and deploys only after those checks pass. It applies no migration. Keep Agent 2.6.14.

On the original iPhone Chrome: refresh the dashboard and confirm 2.5.25. Test direct Connect after at least three minutes idle, explicit View only, manual Acquire control, background/foreground, reconnect, typing and scroll. If prompted, tap **Tap to display screen**. Confirm explicit View only never grants input and another technician is never displaced automatically. If video remains blank, download the updated speed report from that failed session. Physical-device acceptance remains pending until this test.

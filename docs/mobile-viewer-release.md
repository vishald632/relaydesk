# Dashboard 2.5.15: mobile viewer

This dashboard-only release keeps Agent 2.6.14 unchanged. It improves the existing native remote-view browser UI, using familiar trackpad/direct-touch gestures as a reference.

- Fit computes the remote image size from the actual viewport content area after toolbar/safe-area padding, retaining aspect ratio. Fit and Actual work after Fill.
- Pinch zoom preserves the point under the fingers and supports small starting scales for 4K desktops. Two-pointer events are sampled together once per frame to distinguish pinch from parallel scrolling.
- The space around a fitted screen works as a trackpad. View-only users can pan and zoom without injecting remote input. Trackpad movement pans the enlarged view to keep the pointer visible.
- Mobile beforeinput deletion, physical key deletion and IME composition are handled without duplicate text/backspaces. While typing, the drawer moves into the visible viewport and special keys form a horizontal strip, so the phone keyboard does not hide the text field. Input uses a 16px font to avoid automatic phone-browser input zoom.
- Screen padding follows the measured toolbar height; mobile controls retain 44px touch targets and landscape reserves less top space.

Tests exercise shipped handlers for pinch/scroll separation, read-only navigation, canvas targeting, hidden-surface isolation, mobile deletion/composition, 4K fit/anchor geometry and existing mouse/keyboard/clipboard behavior. Browser fixtures check portrait/tablet/landscape layout and rendered pinch at 320, 390, 768 and 844 pixels across Chromium, Firefox and WebKit. Emulation does not replace real Android/iPhone keyboard and touch acceptance testing.

Deploy using Deploy-Mobile-Viewer.ps1 from the release ZIP. Keep Agent 2.6.14 installed, refresh the dashboard and reopen viewers. No database migration, agent installer replacement or automatic production deployment.

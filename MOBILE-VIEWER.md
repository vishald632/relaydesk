# RelayDesk Mobile Viewer 2.0

RelayDesk 1.14 makes the browser viewer usable as a phone-first remote-control client while preserving the desktop viewer.

## Input modes

- **Direct touch** maps taps to the actual rendered remote-screen content, including cropped Fill mode.
- **Trackpad** keeps a visible remote pointer. Drag to move it and tap to click.
- Tap sends a left click, double-tap sends a double-click, and long-press sends a right click.
- Direct-touch dragging sends pointer down, movement, and pointer up.
- Two-finger vertical movement sends wheel scrolling.
- Pinching changes viewer zoom without sending unwanted remote input.

The selected input mode is remembered locally on the technician device.

## Mobile controls

The bottom toolbar adds phone-sized controls for:

- direct-touch or trackpad mode
- the remote keyboard drawer
- view and network-quality settings
- the existing tools drawer
- collapsing and restoring the toolbar
- stopping the session

The keyboard drawer supports typed text, Ctrl, Alt, Shift, Windows, Escape, Tab, Enter, Backspace, Delete, arrows, Alt+Tab, Copy, Paste, and Select all.

## View settings

- Quality: Auto, Data saver, Balanced, Sharp text, Maximum
- Scaling: Fit screen, Fill screen, Actual size
- Statistics: Hidden, Compact, Detailed
- Cursor: Remote touch cursor, Browser pointer, Hidden
- Orientation: Automatic, Portrait, Landscape when supported by the browser

Auto quality continues to use the browser network profile. A manual preset remains selected across viewer sessions.

## Lifecycle recovery

- Wi-Fi/mobile-network changes refresh the network profile and rebuild the WebRTC connection.
- Returning from the back-forward cache or another app renews the wake lock and reconnects the viewer.
- Viewport and orientation changes recalculate scaling and pointer placement.
- Safe-area insets keep controls above phone home indicators.

## Required real-device validation

Before a public release, validate:

1. Android Chrome and Samsung Internet.
2. iPhone Safari and an installed iOS home-screen app.
3. iPad Safari in portrait and landscape.
4. Wi-Fi to mobile-data handoff and back.
5. Windows display scaling at 100%, 125%, 150%, and 200%.
6. One monitor, portrait monitor, multiple monitors, and combined-monitor view.
7. Direct touch, trackpad, long-press, double-tap, drag, scroll, and pinch.
8. Fit, Fill, and Actual-size coordinate accuracy.

Browser simulation tests do not replace this real-device matrix.

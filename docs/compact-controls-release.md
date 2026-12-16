# RelayDesk 2.5.9 — aligned controls and touch-only tuning

Display now has a full-width monitor field, a wrapping action row and a compact zoom group. Buttons use natural widths and bounded heights rather than stretching into implicit grid rows. Quality, scaling and statistics remain in a responsive settings grid. The duplicate Show stats button is hidden; Statistics is the single visible control.

Pointer sensitivity and scroll speed currently affect touch gestures, not normal mouse movement/wheel input. Those controls, touch cursor and orientation settings move out of Display into a collapsed Touch input options section under Input, visible only on touch-capable devices. Their existing handlers/preferences remain supported for phones/tablets; no input transport or coordinate mapping is changed.

Fleet Connect and View only share one aligned action group with equal button heights. On narrow screens the action group uses its own row. Previous/Next and the page counter are omitted for a one-page fleet; pagination remains functional for larger fleets.

Validation includes full application and input/scroll/safety regressions; Chromium/Firefox/WebKit fixture coverage for 320px phone, 390px phone, 768px tablet, 844px landscape and 1440px desktop; both themes, display button heights, panel overflow, fleet alignment, touch-only settings, one/multiple-page behavior and screenshots of the actual Display panel. Real Windows input and physical phone keyboards remain a deployment acceptance check.

Dashboard/Worker update only, without database migration or agent reinstall. Extract the checked ZIP and run Deploy-Compact-Controls.ps1, then confirm Dashboard 2.5.9 and review Display, Input and the fleet on desktop/mobile. The script validates files, tests, checks existing migration history, backs up D1, dry-runs and deploys in your Cloudflare account. Keep the previous working ZIP for code rollback; no database restore is needed.

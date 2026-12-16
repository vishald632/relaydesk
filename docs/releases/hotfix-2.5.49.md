# Dashboard 2.5.49 — screen selector above the remote display

The user's screenshot showed the multi-monitor strip covering the remote browser's tabs and controls. The strip now lives in the viewer header, outside the remote screen and its input surface. It participates in normal grid layout rather than absolute positioning over the video. On narrow windows it occupies a separate header row with horizontal scrolling when needed. Header resize observation recalculates the viewer scale when controls wrap or the monitor list changes.

This is a layout correction. The existing immediate/queued monitor-switching behavior, keyboard/mouse transport, authorization, capture, native agent and database are unchanged. Native Agent remains 2.6.15; no installer or migration is needed.

Validation uses TypeScript checking, the production build, existing monitor handler/API regressions, dashboard and viewer geometry/window checks, source-pin verification and a deployment dry run. Physical two-monitor viewing on the user's Mac/Windows combination remains a manual visual check after refresh. No full application test-suite rerun is claimed for this layout-only change.

Preserve production variables, keys, bindings, schedules, Default placement and account/device data when deploying.

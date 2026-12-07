# Screen & Application Sharing — working notes (25 Nov 2026)

Frontend-only change. No new dependency, no env var, no media-service change: the media-service does not need a restart. The frontend dev server picks up the changes by HMR; restart it only if it is not already running.

## Runbook

1. In frontend: npm test — expect 241 tests to pass (screenShare 15, speakerView 31, callSlice 27, reconnect 10, plus the rest of the suite). The header badge, the error banner and the list Sharing chip have no unit tests; they are covered by the two-tab checks below.
2. In frontend: npm run build — the merge check. It typechecks the shared files the change touches (engine.ts, callSlice.ts, CallPage.tsx, VideoGrid.tsx, speakerView.ts, VideoCard.tsx).

## Two-tab checks

Join the same room in two tabs (or two browsers).

- Share from tab A: click the screen button in Controls, pick Entire Screen in the browser picker. Tab B shows the screen tile with tab A name and a Screen badge, and both tabs show the header badge Ana is presenting (or You are presenting in tab A). Stop from the button in tab A: the tile and the badge disappear in both tabs.
- Auto-switch: be in Gallery view in tab B, then share from tab A. Tab B switches to speaker view on its own: the shared screen large, everyone else in the filmstrip (below, or on the right if Side is picked in the layout menu). Stop the share: tab B goes back to Gallery view. Repeat from List view: same switch, and stopping returns to List view.
- Pick a layout mid-share: while tab A shares, pick List view in tab B from the layout menu. Tab B shows the shared screen large with the rest as name rows. Stop the share: tab B stays in List view, it is not yanked back to Gallery.
- Stop from the browser chrome: share again from tab A, then use the browser own Stop sharing control (the floating pill or the tab indicator). Tab A sharing state clears, the button goes back to Share screen, and the tile and badge disappear in tab B. No ghost tile.
- Deny the permission: click the screen button, then Deny (or Cancel) in the browser prompt. A red banner appears saying screen sharing was blocked or cancelled, telling you to try again and choose what to share. Dismiss it with the X. Click the button again and allow: sharing starts, no banner.
- Tab share vs window share: share from tab A and pick a browser tab in the picker, then repeat picking an application window. Both work; the tile and the presenter badge look the same either way.
- List view: pick List view from the layout menu while tab A is sharing. Tab B shows the shared screen large and the rest as name rows on the right, tab A row with a sky Sharing chip. The sharing peer own row is not duplicated in the list.
- Double-click: double-click the screen button fast. Only one picker opens and only one screen tile appears in tab B.
- Second sharer: while tab A shares, share from tab B too. Both tiles appear, and the header badge reads Ana and 1 more are presenting (names follow join order). Stop one: the badge drops back to a single presenter.

## If the build or tests fail

- A type error naming screenShareErrorSet or presenterLabel usually means an import did not land: check the import blocks in engine.ts, CallPage.tsx and callSlice.ts export list.
- A test failure in screenShare.test.ts about isScreenShareSupported usually means the test env gained a navigator global: the false case expects the plain node env.

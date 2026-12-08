# Retain the selected tab when search results refresh

Size: medium

## Goal

Keep the selected tab and keyboard focus when results refresh. The paths and command in this example belong to a fictional repository.

## Architecture

The renderer owns tab selection. The workspace chapter describes the expected keyboard behavior.

## Steps

### 1. Preserve tab selection across a refresh
Architecture: `docs/architecture/07-workspace.md#selected-tab` assigns selection to the renderer.
Files: Renderer tab state and the existing tab selection tests.
Acceptance: Refreshing results keeps the selected tab when its identifier still exists.
Verify: `npm run test:tabs`

### 2. Restore focus to the selected tab after the list updates
Architecture: `docs/architecture/07-workspace.md#keyboard-focus` gives the selected tab keyboard focus.
Files: Renderer tab list and its existing keyboard interaction tests.
Acceptance: After a refresh, pressing the right arrow moves focus once from the previously selected tab.
Verify: `npm run test:tabs`

## Open questions

None

## Out of scope

Tab behavior when a search removes the selected tab.

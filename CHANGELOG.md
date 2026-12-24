# Changelog

Notable changes to The FeedLine.

## Unreleased

### Added

- Saving a story stores its whole comment thread for offline reading.
- Back button on author profiles.
- Link previews, install screenshots, font licenses and contributor docs.

### Changed

- Replies are collapsed by default, with "Show replies" on each comment and "Expand all" for the whole thread.
- The app and the stories stored for offline reading are versioned separately, so updates no longer delete offline stories.
- Custom keywords in My Interests are searched before topics.

### Fixed

- A story still opens when its comments can't be loaded.
- One slow API no longer holds up a story page for up to 30 seconds.
- Stalled downloads time out instead of hanging.
- "Skip to content" no longer opens a "Page not found" page.
- The search box gets focus when you open Search.
- Malformed links show "Page not found" instead of failing silently.

## 1.0.0 (2026-12-20)

- First release.

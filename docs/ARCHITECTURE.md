# Architecture

Yomikura is a **client shell** (web, PWA, or Tauri desktop) over Suwayomi-compatible backends. Extension repositories are user-configured metadata sources.

```text
Yomikura client (one React codebase)
  Web / PWA in browser          OR          Tauri desktop shell
  React + TypeScript + Vite                 + tray, updater, local data path
  UI, reader, settings, extension metadata

        GraphQL / HTTP
              |
              v

Suwayomi Server (remote URL or local on desktop)
  extensions, library DB, browse/search, chapters, downloads, tracking

              |
              v

Extension repositories (user-added)
  index.json / protobuf extension stores — not shipped by Yomikura
```

## Ownership Boundaries

| Concern | Frontend | Backend |
| --- | --- | --- |
| App layout and navigation | Owns | No |
| Theme and client preferences | Owns | No |
| Server URL setting | Owns | No |
| Reader controls | Owns | No |
| Library state | Displays | Owns |
| Source search/browse | Requests | Owns |
| Manga details and chapters | Displays | Owns |
| Chapter page URLs/data | Renders | Owns |
| Extension repo metadata | Fetches/displays | May expose installed state |
| Extension install/update/run | No | Owns |
| Downloads | Displays controls/status | Owns |
| Backups | Displays workflow | Owns |
| Tracking | Displays workflow | Owns integration |

## Frontend Stack

The client stack is:

- React
- TypeScript
- Vite
- Tailwind CSS
- React Router
- TanStack Query
- `graphql-request`
- Zustand
- IndexedDB or localStorage for client preferences

This stack is deliberately small. It keeps the app flexible enough for a custom reader UI without introducing a large UI framework that fights the design.

## Route Map

Core routes:

```text
/
/library
/updates
/history
/browse
/browse/sources
/browse/extensions
/browse/extension-repos
/manga/:mangaId
/reader/:chapterId
/settings
```

The root route waits for settings hydration and opens the saved start screen. Library is the default. Only Library, Updates, History, Discover and Downloads are valid start screens. Explicit URLs, installed PWA shortcuts and native launch requests keep their own targets. The existing PWA manifest continues to target Library to preserve installed app identity.

The sidebar and compact bar share one route tree. Compact navigation has four configurable positions and a fixed More button. Choosing an existing tab swaps positions. The omitted screen stays available in More. Sidebar placement and label visibility are display preferences. They never remap Alt+1 through Alt+5. Web titles use localized destination names and omit search, source, account, book and chapter data. Incognito and the privacy curtain use the application name alone.

Settings opened over a destination and Settings opened directly both use the same page. Quick Open and Settings search use the same eligibility rules. Lazy targets may claim focus after they mount only while the user has left focus on the fallback.

### Reading desk

Library and the reader open the same device-local desk. Readers explicitly keep a book, close it or reopen it. The desk remembers up to eight recently closed books. Clearing that list leaves reading progress and library membership alone. Launching the app never automatically opens a book.

The IndexedDB store `yomikura-reading-desk/books` scopes the two ID lists to the active profile, endpoint, demo mode and library marker. Live libraries need a marker. The desk looks up titles and positions in visible device history each time it opens. It hides during Incognito and when the privacy curtain is enabled. Removing a title from history invalidates open desks. The lists contain numeric references and can outlive a hidden history entry. The reference becomes usable again if the reader reads that book again.

Opening a book requires a matching progress record and either matching saved chapter metadata or a verified server response. A temporary in-memory check also verifies the chapter the reader actually receives before applying progress. Only an opaque ticket travels in navigation state. The existing reader owns page loading, conflict resolution and position writes.

### Desktop exit and reset

Closing to the tray hides the window. Locking the window can pause device copies while the managed server continues to run. A normal window close, menu Quit or tray Quit asks the main webview for a device queue checkpoint. The native owner accepts a reply only for the outstanding quit request. Navigation to a new document invalidates an old request.

- Active maintenance and a detected restore on the running owned server keep the app open. A remote library owns its own restore. Recovery records survive either outcome.
- A ready acknowledgement allows the native owner to stop its child process. Windows asks before continuing when a checkpoint fails, the bridge is unavailable or the request takes longer than 15 seconds. Cancelling retains the queue guard until the write settles. A later explicit quit can ask again if storage has stalled.
- This coordination covers normal user-initiated quit. The updater retains its separate pre-install checks. Forced process termination and power loss still depend on previously written recovery data.
- Setup and configuration resets check restore state, device storage and the queue checkpoint before stopping the managed engine. They verify the local settings snapshot before navigating. Resetting preferences does not erase manga files or authorize a hard wipe.

The managed runtime follows the [backend qualification policy](MANAGED_BACKEND.md). Server database tuning, server log retention and the server's own tray remain operator settings.

## API Rule

Do not hallucinate Suwayomi GraphQL fields.

Before implementing real API calls, inspect the running Suwayomi schema and document the exact queries and mutations in [API Notes](API_NOTES.md). Until then, route shells and UI states must not claim real backend support.

## Extension Repository Rule

Keiyoushi-style indexes are catalog metadata. The frontend may validate and parse metadata fields such as package name, APK filename, language, version, source list, icon path, and NSFW flag.

The frontend must not execute APKs, translate Kotlin extension code, bypass source websites, or pretend browser-side extension installation is possible.

## Web, PWA & Desktop Boundaries

- **Web/PWA:** App shell and preferences in browser storage; optional IndexedDB chapter cache.
- **Desktop:** Same UI in Tauri; Suwayomi data + optional JRE in a user-chosen folder; system tray and auto-updater.
- **All platforms:** No extension execution or content scraping in the Yomikura UI layer.

### Cancelled device downloads

The browser and the Desktop webview use the same device queue and verified page checkpoints. A native page request changes the transport only. Retaining completed pages after a user cancels is off by default and scoped to the current storage profile, server, verified library identity and demo status. The preference applies only to device downloads. It cannot change Suwayomi's server queue.

A job must be eligible when requested and at cancellation. Jobs started in Incognito, under the privacy curtain, before opting in, or without a recorded eligibility decision cannot gain eligibility through a pause, retry or restart. The job stores only an eligibility flag. The cleanup pass retires previously cancelled temporary entries with no flag. This rule does not remove paused downloads or completed copies.

An eligible cancellation can leave a dormant failed job with a bounded expiry. It is neither a saved chapter nor a request to resume. An explicit retry must still check the current chapter manifest and each cached page. Automatic requests cannot claim a retained job. Only complete, verified pages can be reused. Bytes from an interrupted image response are never spliced together.

While the library is open, cleanup sweeps expired or excess temporary pages. Disabling retention also requests cleanup. Cleanup detaches the expired attempt before removing unreferenced bytes, and can retry if interrupted. Saved chapters have independent ownership. The host does not run a background service after exit.

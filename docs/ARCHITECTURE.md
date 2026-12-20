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

### Browsing context

The sidebar, compact navigation, Quick Open destinations and Alt+1–5 use the latest view for each section in the current window. Back and Forward restore the corresponding history entry. The reader keeps its own page and chapter anchors. Going through Book Details to the reader and returning to the book keeps the originating list. Opening a specific URL or a server-queue notification still takes precedence. Discover can restore a search draft without automatically contacting sources.

- **In memory** the app keeps recent list views, scroll positions, the active collection or grouping, search drafts and selected tabs. View and position maps hold up to 100 entries each. The Library tracks up to 60 separate shelf positions and distinguishes filter, search, sort and layout changes.
- **In preferences** Library layout, filters and sorting use profile, endpoint, demo status and library identity. Remember last selected collection is optional and off by default. It stores a stable collection ID when available, never a position in the tab strip. Dynamic grouping labels, typed searches, scroll positions, open menus and bulk selections are excluded. A confirmed missing collection falls back to All. Device-wide preferences such as cover density remain shared.
- **On the Web** an explicit search or metadata filter can already be part of the URL. Navigation does not add the query to saved book links. A submitted search can reload in its original tab with a matching owner. The tab stores a session identifier and scope for this check. The browser history entry carries an opaque identifier for the submitted search and a local profile/library marker for metadata filters. Changing account, library, profile or privacy mode retires the active navigation memory. Incognito and privacy-curtain mode disable collection memory.

### Checking a single chapter list

The action beside the chapter count asks the selected Suwayomi source for chapters only. The header and pull gesture still request book details and chapters together. Both controls share one pending action, keep existing rows usable, and wait for a live readback of the same edition. The list is checked against the chapter IDs in the source response before replacing the cached snapshot. The addition count compares IDs across the full list, including rows hidden by filters. Neither action starts a library-wide update or marks a chapter read.

Changing the book, connection, account or privacy mode retires the request in this window. A server operation already submitted may finish independently. The next visit can read that server state. A previous automatic read cannot overwrite the verified list after a manual check.

### System notifications

Web and Windows use the same [bundled notification text](../src/locales/alerts/en.json). The Windows host selects its own text from a language code, escapes it for the toast and maps fixed action identifiers to approved destinations. The browser sends localized labels separately from the worker's action identifiers. English confirmation text remains available if an action arrives before the selected language has loaded.

A library check can begin while the shell is testing the connection. The monitor keeps the observed start time in memory for the same library, profile and enabled preferences. It checks the result, current run and library identity before reporting success. A newer run, cancellation or privacy change invalidates pending work. Turning off notifications while a test is pending retires the feedback immediately. A successful test acknowledges the system handoff. The operating system controls banner visibility.

### Empty screens

Empty screens can render a decorative reading spirit beside their existing explanation and actions. The current screen or shelf visit owns the pose so temporary results, typing and background refreshes cannot reshuffle it. The artwork loads separately. Its selection uses no persistent storage. The show-spirit preference, Incognito, forced colors and reduced motion are respected. The reader canvas and startup artwork are independent.

### Bookmark labels

A reader can add a short label beside a bookmarked chapter in **Chapters**. The chapter search includes the labels on that device. Exact chapter-number searches retain their original meaning. **Library actions → Bookmark labels** searches across the current library. The index opens Book Details so browsing a reference does not start a chapter or change progress.

Each profile, endpoint, demo mode and library marker has its own device-local scope in IndexedDB. The label key includes the book ID and title, chapter ID, name, number and translation group. Two tabs can read the same label. A write or removal succeeds only if its previously observed revision still matches. The editor keeps its draft available after a conflicting write or storage failure.

Removing the bookmark leaves its label in place. To remove a label from a missing or renamed book, include detached labels in the Library index and use the edit control. The index does not open a replacement book for a missing reference. Incognito and the privacy curtain disable labels. Labels are stored as text on this device, so clearing site or WebView data can erase them. They are excluded from server notes, synchronization, library backups and edition migration.

### Reading desk

Library and the reader open the same device-local desk. Readers explicitly keep a book, close it or reopen it. The desk remembers up to eight recently closed books. Clearing that list leaves reading progress and library membership alone. Launching the app never automatically opens a book.

The IndexedDB store `yomikura-reading-desk/books` scopes the two ID lists to the active profile, endpoint, demo mode and library marker. Live libraries need a marker. The desk looks up titles and positions in visible device history each time it opens. It hides during Incognito and when the privacy curtain is enabled. Removing a title from history invalidates open desks. The lists contain numeric references and can outlive a hidden history entry. The reference becomes usable again if the reader reads that book again.

Opening a book requires a matching progress record and either matching saved chapter metadata or a verified server response. A temporary in-memory check also verifies the chapter the reader actually receives before applying progress. Only an opaque ticket travels in navigation state. The existing reader owns page loading, conflict resolution and position writes.

### Windows chapter references

From **Page actions**, choose **Open in reference window** to compare a chapter with the main reader. Up to four references can each change pages, direction-aware navigation, zoom and fit independently. Only the main reader saves progress. The separate windows are temporary, read-only and unavailable with Incognito, the privacy curtain or the Windows reading-room lock enabled.

The main window handles authenticated requests and sends one requested image at a time. A reference cannot issue application commands, change library settings or start another download queue. Switching libraries or accounts, starting a restore, enabling privacy protection, hiding to the tray or reloading the main window retires these sessions. Closing a reference leaves the main reader open. A live edition must match its source, URL, chapter and order. Device references stay bound to the opened copy and verify saved checksums where available. A legacy copy without checksums cannot detect every replacement of an image at the same URL.

### Desktop exit and reset

Closing to the tray hides the window. Locking the window can pause device copies while the managed server continues to run. A normal window close, menu Quit or tray Quit asks the main webview for a device queue checkpoint. The native owner accepts a reply only for the outstanding quit request. Navigation to a new document invalidates an old request.

- Active maintenance and a detected restore on the running owned server keep the app open. A remote library owns its own restore. Recovery records survive either outcome.
- A ready acknowledgement allows the native owner to stop its child process. Windows asks before continuing when a checkpoint fails, the bridge is unavailable or the request takes longer than 15 seconds. Cancelling retains the queue guard until the write settles. A later explicit quit can ask again if storage has stalled.
- This coordination covers normal user-initiated quit. The updater retains its separate pre-install checks. Forced process termination and power loss still depend on previously written recovery data.
- Setup and configuration resets check restore state, device storage and the queue checkpoint before stopping the managed engine. They verify the local settings snapshot before navigating. Resetting preferences does not erase manga files or authorize a hard wipe.

On Windows, the host starts the pinned Suwayomi JAR through a small Java entry point built into Desktop. Building Desktop requires a JDK with javac 17 or newer. Users still run the existing supported Java runtime. The host verifies the server and the generated launcher, keeps read handles to both and uses a private stdin pipe. The launcher has no network stop endpoint. It keeps server temporary files in the library's runtime-temp folder. For non-ASCII paths, the native JNA DLL may be extracted to the user's Windows temporary folder.

Normal Quit and explicit stop close the pipe so Java can run Suwayomi's database and server shutdown hooks. The host waits up to ten seconds for the owned child. A stalled child remains owned and cannot be reused for a new launch or Local import. A forced exit from the normal Quit path requires confirmation. External servers retain their own shutdown policy. A successful process exit alone cannot establish storage durability.

The opt-in Rust test `stock_server_persists_the_last_acknowledgement_on_immediate_quit` requires a local copy of the pinned JAR in `YOMIKURA_TEST_JAR` and a supported Java home in `YOMIKURA_TEST_JAVA_HOME`. It starts isolated servers, confirms a bookmark and a page change, requests immediate exit, restarts and reads the stored chapter. It leaves temporary fixtures for inspection.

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

### Interrupted device images

During an active device download, a same-origin browser request or an unauthenticated Desktop page request can retry a broken transfer once. The server must advertise byte ranges and supply a strong entity tag, a known length up to 32 MiB, and an unencoded image. The prefix lives only in memory. A matching 206 must cover the exact remaining bytes with the same tag, total and image type. A complete 200 replaces the prefix. Other results fail the page. The job checks its library, privacy state and attempt around the retry. Only complete images that pass decoding and the ordinary page checks can become checkpoints.

This adapts the range request in [Mihon's download helper](https://github.com/mihonapp/mihon/blob/feadad5e1e2bf638be6e2ca317d11657b09d4596/core/common/src/main/kotlin/eu/kanade/tachiyomi/network/OkHttpExtensions.kt#L119-L147) with [If-Range validation](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.5). Availability depends on the server and route. [Mihon issue 4124](https://github.com/mihonapp/mihon/issues/4124) illustrates source-specific failures. There is no assumption that Suwayomi or a particular extension supports resumption. A pause, cancellation, restart or unverifiable transfer discards partial bytes. The usual whole-page retry and completed-page recovery remain available.

### Cancelled device downloads

The browser and the Desktop webview use the same device queue and verified page checkpoints. A native page request changes the transport only. Retaining completed pages after a user cancels is off by default and scoped to the current storage profile, server, verified library identity and demo status. The preference applies only to device downloads. It cannot change Suwayomi's server queue.

A job must be eligible when requested and at cancellation. Jobs started in Incognito, under the privacy curtain, before opting in, or without a recorded eligibility decision cannot gain eligibility through a pause, retry or restart. The job stores only an eligibility flag. The cleanup pass retires previously cancelled temporary entries with no flag. This rule does not remove paused downloads or completed copies.

An eligible cancellation can leave a dormant failed job with a bounded expiry. It is neither a saved chapter nor a request to resume. An explicit retry must still check the current chapter manifest and each cached page. Automatic requests cannot claim a retained job. Only complete, verified pages can be reused. Bytes from an interrupted image response are never spliced together.

While the library is open, cleanup sweeps expired or excess temporary pages. Disabling retention also requests cleanup. Cleanup detaches the expired attempt before removing unreferenced bytes, and can retry if interrupted. Saved chapters have independent ownership. The host does not run a background service after exit.

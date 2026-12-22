# DanceEverywhere — TODO List

Prioritized list of bugs and missing features identified in the current codebase.

See [Privacy, Roles, and Session Requirements](./privacy-and-session-requirements.md) for mandatory Host/Visitor privacy invariants that govern every feature below.

---

## Bugs

- [x] **Fix ESLint error in `MapView`** (`client/src/components/Map/MapView.jsx`)
  - `npm run lint` currently fails with `react-hooks/set-state-in-effect` because `setPosition` is called synchronously inside `useEffect`. Derive the map center from `currentUser?.location` instead of mirroring it in state.
- [x] **Handle geolocation failures & Leaflet hidden-tab sizing** (`client/src/components/Map/MapView.jsx`, `client/src/App.jsx`)
  - `navigator.geolocation.getCurrentPosition` has no error callback, so denied permissions or timeouts leave the map stuck on `"Loading Map..."` and block starting a session.
  - Because the Map tab mounts hidden (`opacity-0`, `z-0`), call `map.invalidateSize()` when switching to the Map tab to avoid blank/misaligned tiles.
- [x] **Fix `AreaChat` container height for scrolling** (`client/src/components/Chat/AreaChat.jsx`, `client/src/App.jsx`)
  - Add `h-full` to the active chat wrapper (matching the offline state) and `min-h-0` to the scrollable message list so messages scroll properly within the viewport.
- [x] **Stop re-binding all backend listeners on session state changes** (`client/src/App.jsx`, `client/src/services/mockBackend.js`)
  - `useEffect` includes `currentUser` in its dependency array and calls `mockBackend.removeAllListeners()` on cleanup, tearing down and re-registering all listeners whenever a session starts/stops. Filter `currentUser` using a ref and remove individual listeners on unmount.
- [x] **Replace hardcoded `'current-user'` ID on the server** (`server/index.js`)
  - Multiple real clients currently overwrite each other in `activeSessions` and `connections`, and one client disconnecting stops the simulation for everyone.
- [x] **Fix shared `inProximity` mutation across users** (`server/index.js`)
  - `user.inProximity` is stored directly on the target user object instead of per-user pair, which will cause missed/incorrect proximity alerts with multiple real clients.
- [x] **Bound or clear in-memory `messages` array on the server** (`server/index.js`)
  - Every chat message is appended to `messages` indefinitely without cleanup, causing an unbounded memory leak over time.
- [x] **Make WebSocket URL configurable** (`client/src/services/socketService.js`)
  - `ws://localhost:8080` is hardcoded, which breaks testing on mobile devices over LAN or deploying to another host. Use an environment variable (e.g., `import.meta.env.VITE_WS_URL`).
- [x] **Remove duplicate state emissions & unused return value in `mockBackend`** (`client/src/services/mockBackend.js`)
  - `stopSession()` emits `sessionUpdated` and `usersUpdated` locally while the server also sends both events back. `startSession()` also constructs and returns a provisional user object that isn't used.

---

## Missing Features

### Core Real-Time & Location Functionality
- [x] **Real multi-user Host/Visitor sessions & range-gated session chat** (`server/index.js`, `client/src/`)
  - Separate public Host sessions from private transient Visitor state; broadcast only active Hosts; add configurable Host session range and pre-share Host warning; enforce server-side range-gated per-Host session chat (read and write); auto-expire Host sessions; emit zero Visitor proximity alerts or presence signals.
- [x] **Continuous live location tracking** (`client/src/components/Map/MapView.jsx`, `client/src/services/sessionService.js`)
  - Use `navigator.geolocation.watchPosition` and send throttled `updateLocation` events. Visitor updates must remain strictly local + transient server-side range checks (never stored, logged, or broadcast), while Host updates move their live session pin.
- [ ] **Automatic session expiration & live countdown timer** (`server/index.js`, `client/src/components/Session/SessionControls.jsx`)
  - Server-side automatic Host session expiration when `endTime` is reached is implemented; remaining work is displaying a live countdown timer (plus an option to extend) in the Live Host Session card.
- [ ] **WebSocket connection status & session recovery** (`client/src/services/socketService.js`, `client/src/App.jsx`)
  - Display online/reconnecting status in the header and re-sync active Host session state if the WebSocket reconnects.
- [x] **Toggleable mock/simulation mode** (`server/index.js`)
  - Gate mock Host generation and simulated chat replies behind an env flag (`ENABLE_MOCK_USERS=false` disables them).
- [ ] **Notification queue & optional alert sounds** (`client/src/App.jsx`, `client/src/components/Notifications/NotificationToast.jsx`)
  - Queue multiple **Host-to-Host** proximity alerts so simultaneous entries don't overwrite each other, and optionally add sound/browser notifications. Proximity alerts must apply **only to other active Hosts**, never Visitors.

### DanceEverywhere Product Features
- [ ] **Optional guest nicknames & avatars (no login required)**
  - No authentication or account creation will be required (see [privacy requirements](./privacy-and-session-requirements.md)). Optionally support ephemeral guest nicknames/avatars instead of anonymous `User xxxx` / `Host xxxx` labels.
- [ ] **Dance-specific session attributes & filtering**
  - Allow Hosts to tag sessions with dance styles/genres (e.g., salsa, hip-hop, breaking, swing), skill level, or a short status/spot note, and filter nearby Host sessions on the map.
- [ ] **Privacy & safety controls**
  - Configurable Host session range and strict Visitor non-discoverability are implemented; remaining items are optional Host location fuzzing (approximate area vs. exact pin) and basic block/report controls.

### Codebase Hygiene & Developer Experience
- [x] **Refactor/rename `mockBackend.js`** (`client/src/services/sessionService.js`)
  - Rename to a clearer name like `sessionService.js` now that it communicates with the real WebSocket server.
- [x] **Clean up unused dependencies & leftover template files**
  - Remove unused `date-fns` from `client/package.json` (or use it for formatting countdowns/timestamps).
  - Delete unused `client/src/App.css` and stale `client/build_log.txt`.
  - Replace the default Vite `client/README.md` and add a root `README.md` with setup instructions.
- [ ] **Add monorepo scripts & automated tests** (`package.json`)
  - Add root scripts to run client and server together (e.g., `dev`, `lint`, `build`) and set up unit/integration tests covering server proximity/session logic, client components, and the privacy/security checklist in [privacy-and-session-requirements.md](./privacy-and-session-requirements.md).

### Optional
- [ ] **Optional lightweight persistence with Turso** (`server/index.js`)
  - Keep real-time state, transient Visitor coordinates, and server-side range-gated chat enforcement strictly in memory on the existing Node WebSocket (`ws`) server (avoid adding a separate realtime database like Firebase RTDB, which duplicates the WebSocket layer and conflicts with non-persisted server-side range checks).
  - Optionally introduce **Turso** (free SQLite-compatible database) behind the WebSocket server only when needed to:
    - Persist active (non-expired) Host session metadata and recent per-session chat messages across server restarts, immediately deleting rows when a Host session stops or expires (no post-session Host location history).
    - Store durable moderation records (such as block/report logs) once safety controls are implemented.
  - **Privacy invariants** ([privacy-and-session-requirements.md](./privacy-and-session-requirements.md)): Visitor coordinates must never be persisted or logged, and stored/broadcast chat messages must exclude sender coordinates, distance, or location-derived metadata.

# DanceEverywhere — TODO List

Prioritized list of bugs and missing features identified in the current codebase.

---

## Bugs

- [x] **Fix ESLint error in `MapView`** (`client/src/components/Map/MapView.jsx`)
  - `npm run lint` currently fails with `react-hooks/set-state-in-effect` because `setPosition` is called synchronously inside `useEffect`. Derive the map center from `currentUser?.location` instead of mirroring it in state.
- [x] **Handle geolocation failures & Leaflet hidden-tab sizing** (`client/src/components/Map/MapView.jsx`, `client/src/App.jsx`)
  - `navigator.geolocation.getCurrentPosition` has no error callback, so denied permissions or timeouts leave the map stuck on `"Loading Map..."` and block starting a session.
  - Because the Map tab mounts hidden (`opacity-0`, `z-0`), call `map.invalidateSize()` when switching to the Map tab to avoid blank/misaligned tiles.
- [x] **Fix `AreaChat` container height for scrolling** (`client/src/components/Chat/AreaChat.jsx`, `client/src/App.jsx`)
  - Add `h-full` to the active chat wrapper (matching the offline state) and `min-h-0` to the scrollable message list so messages scroll properly within the viewport.
- [ ] **Stop re-binding all backend listeners on session state changes** (`client/src/App.jsx`, `client/src/services/mockBackend.js`)
  - `useEffect` includes `currentUser` in its dependency array and calls `mockBackend.removeAllListeners()` on cleanup, tearing down and re-registering all listeners whenever a session starts/stops. Filter `currentUser` using a ref and remove individual listeners on unmount.
- [ ] **Replace hardcoded `'current-user'` ID on the server** (`server/index.js`)
  - Multiple real clients currently overwrite each other in `activeSessions` and `connections`, and one client disconnecting stops the simulation for everyone.
- [ ] **Fix shared `inProximity` mutation across users** (`server/index.js`)
  - `user.inProximity` is stored directly on the target user object instead of per-user pair, which will cause missed/incorrect proximity alerts with multiple real clients.
- [ ] **Bound or clear in-memory `messages` array on the server** (`server/index.js`)
  - Every chat message is appended to `messages` indefinitely without cleanup, causing an unbounded memory leak over time.
- [ ] **Make WebSocket URL configurable** (`client/src/services/socketService.js`)
  - `ws://localhost:8080` is hardcoded, which breaks testing on mobile devices over LAN or deploying to another host. Use an environment variable (e.g., `import.meta.env.VITE_WS_URL`).
- [ ] **Remove duplicate state emissions & unused return value in `mockBackend`** (`client/src/services/mockBackend.js`)
  - `stopSession()` emits `sessionUpdated` and `usersUpdated` locally while the server also sends both events back. `startSession()` also constructs and returns a provisional user object that isn't used.

---

## Missing Features

### Core Real-Time & Location Functionality
- [ ] **Real multi-user sessions & proximity-scoped chat** (`server/index.js`)
  - Assign unique IDs per client, broadcast real users' positions to others in range, and deliver chat messages to all real users within the proximity radius (instead of only echoing to the sender + bot replies).
- [ ] **Continuous live location tracking** (`client/src/components/Map/MapView.jsx`, `client/src/services/mockBackend.js`)
  - Use `navigator.geolocation.watchPosition` during active sessions and send throttled updates via the already-stubbed `updateLocation` event.
- [ ] **Automatic session expiration & live countdown timer** (`server/index.js`, `client/src/components/Session/SessionControls.jsx`)
  - Automatically end sessions on the server when `endTime` is reached and show remaining time (plus an option to extend) in the Live Session card.
- [ ] **WebSocket connection status & session recovery** (`client/src/services/socketService.js`, `client/src/App.jsx`)
  - Display online/reconnecting status in the header and re-sync active session state if the WebSocket reconnects.
- [ ] **Toggleable mock/simulation mode** (`server/index.js`)
  - Gate mock user generation and simulated chat replies behind an env flag (e.g., `ENABLE_MOCK_USERS=true`) rather than always running them.
- [ ] **Notification queue & optional alert sounds** (`client/src/App.jsx`, `client/src/components/Notifications/NotificationToast.jsx`)
  - Queue multiple proximity alerts so simultaneous entries don't overwrite each other, and optionally add sound/browser notifications.

### DanceEverywhere Product Features
- [ ] **User identity & profiles**
  - Add authentication or guest nicknames/avatars instead of anonymous `User xxxx` labels.
- [ ] **Dance-specific session attributes & filtering**
  - Allow users to tag sessions with dance styles/genres (e.g., salsa, hip-hop, breaking, swing), skill level, or a short status/spot note, and filter nearby dancers on the map.
- [ ] **Persistence layer**
  - Add a database (or Redis for ephemeral geo-sessions) to persist profiles, recent area chat messages for newly joined users, and session metadata.
- [ ] **Privacy & safety controls**
  - Add configurable proximity radius, optional location fuzzing (approximate area vs. exact pin), and basic block/report controls.

### Codebase Hygiene & Developer Experience
- [ ] **Refactor/rename `mockBackend.js`** (`client/src/services/mockBackend.js`)
  - Rename to a clearer name like `sessionService.js` now that it communicates with the real WebSocket server.
- [ ] **Clean up unused dependencies & leftover template files**
  - Remove unused `date-fns` from `client/package.json` (or use it for formatting countdowns/timestamps).
  - Delete unused `client/src/App.css` and stale `client/build_log.txt`.
  - Replace the default Vite `client/README.md` and add a root `README.md` with setup instructions.
- [ ] **Add monorepo scripts & automated tests** (`package.json`)
  - Add root scripts to run client and server together (e.g., `dev`, `lint`, `build`) and set up unit/integration tests for server proximity/session logic and client components.

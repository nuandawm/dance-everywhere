# Privacy, Roles, and Session Requirements

This document defines mandatory, non-negotiable product and security invariants for **DanceEverywhere**. Every backend service, frontend view, WebSocket/API protocol change, and future feature must respect these requirements.

> **Core Safety Rationale:** DanceEverywhere must never become a tool for tracking, locating, or stalking people with malicious intentions. Only users who explicitly opt in to hosting a public session are discoverable; everyone else remains strictly non-discoverable.

---

## 1. Access Model (No Login Required)

- **No authentication or account is required** to use the application.
- Any user can open the app immediately as a **Visitor**, or create a session to become a **Host** by sharing their location and configuring a session **range** (radius) and **duration**.
- Features such as ephemeral guest nicknames may be introduced later, but account creation or login must not be required to browse, join chats, or host sessions.

---

## 2. User Roles

| Role | Definition | Discoverability |
| :--- | :--- | :--- |
| **Host** | A user who actively creates a session, explicitly opts in to sharing their location, and configures a session range and duration. | **Discoverable** — Hosts are the *only* users whose location is visible to others. |
| **Visitor** | Any user who does not currently have an active hosted session. | **Strictly non-discoverable** — Visitors must never be locatable or detectable by Hosts or other Visitors. |

- A user who is acting as a **Host** can be seen by other Hosts and Visitors solely because they explicitly chose to start a public session.
- A **Visitor** is never discoverable by Hosts or by other Visitors.
- When a Host stops their session (or it expires), they immediately revert to Visitor status and must stop being discoverable.

---

## 3. Asymmetric Discoverability (Core Privacy Invariant)

### Hosts (Discoverable by Explicit Opt-In)
- **Pre-share warning (required):** Before starting a session, the UI **MUST** display a clear informational warning telling the user that by sharing their location, **anyone in the area will be able to locate them on the map**.
- **Active sharing indicator:** While hosting, the UI should clearly indicate that location sharing is active and provide a prominent control to stop sharing at any time.
- **Immediate teardown:** Stopping or expiring a session **MUST** immediately stop broadcasting the Host's location and remove the session marker/area from all other users' maps.

### Visitors (Strictly Non-Discoverable)
- **No location exposure:** Neither Hosts nor other Visitors may ever receive or see a Visitor's location — exact or approximate.
- **No indirect visitor detection signals:** The system **MUST NOT** emit any of the following for Visitors:
  - Proximity alerts or "user entered your area" notifications.
  - Presence lists or "who is here" indicators.
  - Live visitor counts (not even aggregate counts).
  - *Why this matters:* Even indirect signals can be abused (e.g., by moving or resizing a session range to infer or triangulate the presence and movement of silent nearby users).
- **Voluntary participation only:** A Host only learns that a Visitor is participating in their session if the Visitor voluntarily sends a message in that session's chat.
- **Host-to-host alerts only:** If proximity notifications are supported, they may only ever trigger for other active **Hosts** — never for Visitors.

---

## 4. Permitted Uses of Visitor Location

A Visitor's geolocation may be used **exclusively** for two purposes:

1. **Local map positioning:** Centering the Visitor's own map and showing their own position strictly to themselves on their device.
2. **Session chat eligibility:** Determining whether the Visitor is inside a Host's configured session range to gate access to that Host's session chat.

No other feature, metric, analytics event, or notification may collect, expose, or derive data from a Visitor's location.

---

## 5. Map Visibility, Session Range, and Chat Access

- **Map visibility vs. session range:** A Host's configured range defines the **chat and participation boundary only**. Visitors can see active Host sessions on the map from outside the session range so they can discover dance spots and walk/travel to them.
- **Session chat gating (read and write):** Each Host session has its own dedicated session chat. A Visitor **MUST** be inside the Host's configured session range to **both read and send** messages in that session's chat. Outside the range, that session's chat is locked and inaccessible (neither readable nor writable).
- **Leaving the range:** Once a Visitor leaves a Host's session range, they must immediately stop receiving new messages from, and must not be able to send messages to, that session's chat.
- **Overlapping host sessions:** If a Visitor is simultaneously inside the range of multiple Host sessions, they choose which Host's session chat to view and participate in. Each Host session maintains its own separate chat.

---

## 6. Server-Side Enforcement & Transient Data Handling

### Server-Side Range Verification
- The **server** is the source of truth for checking whether a Visitor is inside a Host's session range before delivering chat messages to them or accepting chat messages from them.
- Client-side checks may be used for UX (e.g., showing whether a session chat is unlocked or locked), but must never be trusted for access control.

### Strict Non-Exposure & Non-Persistence of Visitor Coordinates
- Visitor coordinates sent to the server for range validation **MUST** remain strictly transient in memory and be discarded immediately when no longer needed or upon disconnect.
- Visitor coordinates **MUST NEVER** be:
  - Broadcast to any other client.
  - Included in any WebSocket event, API response, or error message.
  - Stored in any database, cache intended for persistence, or analytics store.
  - Written to server logs, debug logs, or access logs.
- Broadcast chat messages **MUST NOT** contain sender coordinates, distance to the Host, or any other location-derived metadata.

### Architectural Isolation
- Maintain public **Host sessions** and private transient **Visitor connection state** in strictly separate data structures on the server so that broadcast loops, map updates, and proximity checks can never accidentally include Visitor records.

---

## 7. Summary Matrix

| Requirement | Host | Visitor |
| :--- | :--- | :--- |
| Login / account required | No | No |
| Location visible on others' maps | **Yes** (explicit opt-in) | **No** (never) |
| Warning required before sharing | **Yes** (anyone in area can locate them) | N/A |
| Can trigger proximity alerts, presence lists, or counts | Only as another Host (never exposing Visitors) | **No** (never) |
| Can see active Hosts on the map | Yes (from outside or inside range) | Yes (from outside or inside range) |
| Can read/send in a Host's session chat | Yes (own session; or others' if inside range) | Only while inside that Host's range |
| Server persistence / logging of location | Session lifetime only (no post-session tracking) | **Never** (strictly transient in memory) |

---

## 8. Development & Code Review Checklist

### Backend / Protocol
- [ ] Public Host sessions and private transient Visitor state are stored in completely separate data structures.
- [ ] Outgoing broadcast events (e.g., active sessions/markers on the map) contain **only** active Host sessions.
- [ ] No proximity alerts, entry events, presence lists, or aggregate counts are emitted for Visitors.
- [ ] Every session chat read/subscribe delivery and message send is validated server-side against the target Host's current session range.
- [ ] When a Visitor moves out of range (or disconnects), they stop receiving messages and cannot send messages to that Host's session chat.
- [ ] Outgoing chat payloads exclude coordinates, distance, and location-derived metadata.
- [ ] Visitor coordinates are never written to databases, persistent caches, error payloads, or logs, and are discarded on disconnect.
- [ ] Ending or expiring a Host session immediately removes it from broadcast state and closes its session discovery.

### Frontend / UI
- [ ] No login wall blocks viewing the map, joining chats in range, or starting a Host session.
- [ ] Before starting a Host session, a clear info/warning message informs the user that anyone in the area will be able to locate them.
- [ ] Hosting UI clearly indicates active location sharing and offers a prominent Stop Sharing action.
- [ ] Visitors can see active Host sessions on the map without having to become Hosts themselves.
- [ ] A Visitor's own marker is rendered strictly locally from their device geolocation.
- [ ] Per-Host session chat is visibly locked (neither readable nor writable) when outside that Host's range, and selectable when inside multiple overlapping Host ranges.
- [ ] No UI displays visitor counts, visitor presence lists, or "someone entered your area" alerts for Visitors.

### Automated Testing / QA
- [ ] Test that a connected Visitor never appears in any broadcast payload sent to Hosts or other Visitors.
- [ ] Test that a Visitor entering/leaving a Host's range triggers zero alerts, events, or count changes for the Host.
- [ ] Test that a Visitor outside a Host's range cannot read/receive or send messages in that Host's session chat.
- [ ] Test that a Visitor inside a Host's range can read and send messages, and loses access immediately upon leaving the range.
- [ ] Test that chat message payloads contain no sender coordinates or distance fields.
- [ ] Test that stopping or expiring a Host session immediately removes the Host from all clients' maps.
- [ ] Test that logs produced during connection, location updates, chat, and disconnect contain no Visitor coordinates.

---

## 9. Implementation Alignment Notes

Key repository components responsible for enforcing these requirements:

- [`server/index.js`](../server/index.js): Separates public Host sessions (`hostSessions`) from private transient Visitor connection state (`clientConnections`), broadcasts only active Hosts (`hostsUpdated`), enforces per-session range-gated chat (read and write) server-side, auto-expires Host sessions, restricts proximity alerts to Host-to-Host (`hostEnteredProximity`), and never broadcasts, persists, or logs Visitor coordinates.
- [`client/src/components/Session/SessionControls.jsx`](../client/src/components/Session/SessionControls.jsx): Provides a configurable Host session **range** control and displays the required pre-share warning message stating that by sharing their location, anyone in the area will be able to locate them.
- [`client/src/components/Chat/AreaChat.jsx`](../client/src/components/Chat/AreaChat.jsx) and [`client/src/App.jsx`](../client/src/App.jsx): Manage per-Host session chats gated on being inside each Host's session area (for both reading and sending), including selecting between overlapping Host session chats and clearing cached messages when leaving a session range.
- [`client/src/components/Map/MapView.jsx`](../client/src/components/Map/MapView.jsx): Displays active Host sessions and their ranges to both Visitors and Hosts, while rendering a Visitor's own location strictly locally.
- [`documentation/TODO.md`](./TODO.md): Tracks remaining work aligned with the no-login and Host/Visitor privacy invariants in this document.

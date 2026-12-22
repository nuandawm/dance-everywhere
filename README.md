# DanceEverywhere

A privacy-first, no-login real-time web app for discovering nearby dance sessions and chatting with people inside each session's area.

## Privacy Model

DanceEverywhere enforces strict asymmetric discoverability (full specification in [documentation/privacy-and-session-requirements.md](./documentation/privacy-and-session-requirements.md)):

- **No login required:** Open the app immediately as a **Visitor** or opt in to start hosting a session as a **Host**.
- **Hosts (discoverable by explicit opt-in):** Hosts share a location, session range, and duration after seeing a pre-share warning. Stopping or expiring a session immediately removes it from all maps.
- **Visitors (strictly non-discoverable):** Visitor coordinates are never broadcast, logged, or persisted — they stay strictly local on the device and transient in server memory solely for server-side chat range checks. No Visitor proximity alerts, presence lists, or counts are ever emitted.
- **Range-gated session chat:** Each Host session has its own chat. The server enforces read and write eligibility against the Host's current session range.

## Architecture

```
DanceEverywhere/
├── client/          # React + Vite + Leaflet + Tailwind frontend
├── server/          # Node.js WebSocket server (in-memory isolated Host/Visitor state)
└── documentation/   # Privacy requirements and TODO list
```

## Prerequisites

- Node.js 18+ (tested on Node 25)
- npm 9+

## Setup

Install workspace dependencies from the repository root:

```bash
npm install
```

## Running Locally

Start the WebSocket server (default port `8080`, mock Hosts enabled by default):

```bash
npm --workspace=server run start
```

Start the frontend dev server in a second terminal:

```bash
npm --workspace=client run dev
```

To run without mock Hosts:

```bash
ENABLE_MOCK_USERS=false npm --workspace=server run start
```

## Environment Variables

### Server (`server/`)
- `PORT` — WebSocket server port (default: `8080`)
- `ENABLE_MOCK_USERS` — Set to `false` to disable simulated mock Hosts and auto-replies (default: enabled)

### Client (`client/`)
- `VITE_WS_URL` — Full WebSocket URL override (e.g., `wss://example.com`)
- `VITE_WS_PORT` — WebSocket port fallback when connecting to the current hostname (default: `8080`)

## Quality Checks

```bash
npm --workspace=client run lint
npm --workspace=client run build
```

## Documentation

- [Privacy, Roles, and Session Requirements](./documentation/privacy-and-session-requirements.md)
- [TODO List](./documentation/TODO.md)

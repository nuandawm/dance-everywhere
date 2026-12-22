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

Start both the WebSocket server and frontend dev server together from the repository root:

```bash
npm run dev
```

Or run them separately:

```bash
npm run dev:server   # WebSocket server on port 8080
npm run dev:client   # Vite dev server
```

To run with simulated mock Hosts enabled:

```bash
ENABLE_MOCK_USERS=true npm run dev:server
```

## Environment Variables

### Server (`server/`)
- `PORT` — WebSocket server port (default: `8080`)
- `ENABLE_MOCK_USERS` — Set to `true` to enable simulated mock Hosts and auto-replies (default: disabled)
- `GEOIP_CITY_DB_PATH` — Optional path to a local MaxMind `GeoLite2-City.mmdb` file for offline IP geolocation plausibility checks (disabled if unset or missing)
- `GEOIP_ASN_DB_PATH` — Optional path to a local MaxMind `GeoLite2-ASN.mmdb` file to block/flag hosting, VPS, or VPN ASNs
- `GEOIP_MAX_DISTANCE_KM` — Maximum allowed distance in km between claimed GPS and coarse IP location (default: `500`, also respects MaxMind's `accuracy_radius`)
- `GEOIP_TRUST_PROXY` — Read client IP from `x-forwarded-for` (rightmost non-private IP) when behind a reverse proxy (default: `true`; set to `false` to ignore forwarded headers)
- `GEOIP_ENFORCE_UPDATE_LOCATION` — Also enforce GeoIP plausibility checks on `updateLocation` events (default: `true`)
- `GEOIP_BLOCK_HOSTING_ASN` — Reject hosting/VPN/datacenter ASNs when `GEOIP_ASN_DB_PATH` is configured (default: `true`)
- `MAXMIND_ACCOUNT_ID` / `MAXMIND_LICENSE_KEY` — Optional MaxMind credentials used by `npm run download:geoip` (and during Render builds) to fetch `.mmdb` databases into `server/data/`; skips gracefully when unset
- `GEOIP_EDITIONS` — Optional comma-separated list of GeoLite2 editions to download (default: `GeoLite2-City,GeoLite2-ASN`)
- `GEOIP_DATA_DIR` — Optional output directory for `npm run download:geoip` (default: `server/data`)
- `GEOIP_FAIL_ON_ERROR` — Set to `true` to make `npm run download:geoip` exit non-zero on download failure (default: `false`, warns and continues)

### Client (`client/`)
- `VITE_WS_URL` — Full WebSocket URL override (e.g., `wss://example.com`)
- `VITE_WS_PORT` — WebSocket port fallback when connecting to the current hostname (default: `8080`)

## Quality Checks & Tests

```bash
npm run lint         # ESLint on client
npm run build        # Production build
npm test             # Run server privacy/integration tests + client component tests
npm run test:server  # Run Node built-in test runner for server & privacy invariants
npm run test:client  # Run Vitest + React Testing Library tests
```

## Documentation

- [Privacy, Roles, and Session Requirements](./documentation/privacy-and-session-requirements.md)
- [TODO List](./documentation/TODO.md)

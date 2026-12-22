# DanceEverywhere Client

React + Vite + Leaflet frontend for **DanceEverywhere**, a privacy-first real-time dance session discovery app.

## Stack

- React 19 + Vite 7
- Tailwind CSS
- Leaflet / React Leaflet
- `lucide-react` icons
- Native WebSocket client (`src/services/socketService.js` and `src/services/sessionService.js`)

## Environment Variables

Optional variables (can be placed in `client/.env.local`):

- `VITE_WS_URL` — Full WebSocket server URL (e.g. `wss://api.example.com`). Overrides host/port detection.
- `VITE_WS_PORT` — WebSocket port when deriving the URL from `window.location.hostname` (defaults to `8080`).

## Scripts

Run from `client/` (or via `--workspace=client` from the repo root):

```bash
npm run dev      # Start Vite dev server
npm run build    # Build production bundle to dist/
npm run lint     # Run ESLint
npm run preview  # Preview the production build locally
```

See the root [README.md](../README.md) and [Privacy, Roles, and Session Requirements](../documentation/privacy-and-session-requirements.md) for architecture and privacy invariants.

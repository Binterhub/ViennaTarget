# NeoTarget

Doctor-targeting web app focused on Zusatzfach **Neonatologie und Pädiatrische Intensivmedizin**, adapted from the Vienna Target / Vienna Doctor Explorer approach.

- Backend: Node.js + Express (password gate, DataMatcherAPI JWT auth, in-memory cache, pagination)
- Frontend: HTML / CSS / Vanilla JS + Chart.js
- Login: server-side shared password (`APP_PASSWORD`) + signed HttpOnly session cookie
- No database

## Product focus

- **Default UX:** Zusatzfach `Neonatologie und Pädiatrische Intensivmedizin` is pre-selected
- **Not exclusive:** Server loads doctors for `SEARCH_COUNTRY` (default `Austria`); users can clear/expand Zusatzfach and browse other specializations
- **Geography:** City is a client-side multi-select filter (not locked to Wien)
- **Login hero:** Full DataDominance “Know Your Client” artwork
- **Post-login hero:** Shorter simplified banner derived from the same source

## Features

- Server-side login password check (env only; never hardcoded under `public/`)
- Signed `neotarget_session` cookie: `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS / production
- Login rate limit (10 attempts / 15 minutes / IP)
- DataMatcherAPI: `X-API-Key` → JWT, auto-refresh on 401
- Paginated upstream fetch (`take` ≤ 500), EVOID dedupe, 15‑minute cache
- Stats: total, focus-Zusatzfach count, cities in current filter, filtered hit count
- Top-10 cities chart for current results
- Filters: name, EVOID, city, main specialization, additional specialization (+ PLZ/Geschlecht if present)
- Sortable paginated table (25 / 50 / 100)
- `/health`, rate-limited `/api/doctors` and `/api/login`

## Auth / login

1. Browser posts `{ password }` to `POST /api/login` (rate-limited).
2. Server compares against **`APP_PASSWORD`** from the environment (timing-safe). Password is never logged and never returned in JSON.
3. On success, server sets **`neotarget_session`**: HMAC-signed payload (`SESSION_SECRET`) with expiry (12h), `HttpOnly; SameSite=Lax`; `Secure` when `NODE_ENV=production`, when the request is HTTPS (`X-Forwarded-Proto` / `req.secure`), or when `COOKIE_SECURE=1`.
4. Protected routes (`/`, `/marken`, `/glossar`, `/datenschutz`, `/app.js`, `/marken.js`, `/styles.css`, `/api/doctors`, `/api/doctors/related`, `/api/fff`, `/api/meta`) require a valid session cookie.
5. Public: `/login`, `/health`, `/impressum`, `/datenschutz-login`, `/datenquellen`, `/usecases`, `/assets`, `/login.css`, `/login.js`.

### How to set the shared password

```bash
cp .env.example .env
# Edit .env — for the current tunnel/demo gate use:
APP_PASSWORD=Delfi8+
SESSION_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
```

On Railway / hosting: set the same vars in the service secrets UI (do not commit `.env`). Restart the process after changing them.

## Setup

```bash
cp .env.example .env
# Set APP_PASSWORD, SESSION_SECRET, DATAMATCHER_API_URL, DATAMATCHER_API_KEY
npm install
```

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `APP_PASSWORD` | yes | Shared login password (server-only) |
| `SESSION_SECRET` | yes (prod) | HMAC secret for session cookies |
| `COOKIE_SECURE` | no | Force Secure cookies `1` / off `0`; default auto |
| `DATAMATCHER_API_URL` | yes (live data) | Base URL of DataMatcherAPI |
| `DATAMATCHER_API_KEY` | yes (live data) | API key sent as `X-API-Key` |
| `SEARCH_COUNTRY` | no | Default `Austria` |
| `PORT` | no | Default `3000` |
| `CACHE_TTL_MINUTES` | no | Default `15` |
| `API_TIMEOUT_MS` | no | Default `30000` |

## Run locally

```bash
npm start
# open http://localhost:3000/login
```

```bash
npm run dev
```

## Tests

```bash
# Upstream API (needs DATAMATCHER_API_URL + DATAMATCHER_API_KEY)
npm run test:api

# Local smoke against a running server (login gate, heroes, authz)
# Tip: USE_MOCK_DATA=1 serves fixture doctors when the API URL is missing
npm start &
npm run test:smoke
```

## Railway

1. Deploy from this repository / branch.
2. Set `APP_PASSWORD`, `SESSION_SECRET`, `DATAMATCHER_API_URL`, `DATAMATCHER_API_KEY`.
3. Health check: `/health`.

## Project layout

```
├── server.js
├── src/
│   ├── auth.js            # Password gate + signed session cookie
│   ├── config.js
│   ├── cache.js
│   └── datamatcher.js
├── public/
│   ├── login.html         # Full DataDominance hero
│   ├── index.html         # App shell + short hero
│   └── assets/
├── scripts/
│   ├── test-api.js
│   └── smoke-local.js
└── .env.example
```

## Notes

- Do not commit `.env` or real API keys / passwords.
- API keys and JWTs never leave the backend.
- This branch is a NeoTarget deliverable adapted inside the ViennaTarget checkout for handoff / rename to a dedicated NeoTarget repo if desired.

# HCP Link Validator

Deutschsprachige Web-App zur selektiven Prüfung von Arzt-Profil-Links über die Expertmed DataMatcherAPI (`https://api.expertmed.at`).

## Funktionen

- Selektionsmaske mit Filtern (Land, Ort, Spezialisierung, Additivfach, Titel, Limit)
- Auswahl der Linktypen (Homepage, LinkedIn, ResearchGate, ORCID, Bild-URL, SV-Profil)
- Vorschau (Ärzte- und URL-Anzahl) und Start erst nach Bestätigung
- Persistente Jobs in PostgreSQL mit Pause / Fortsetzen / Stopp
- Background-Worker mit Rate-Limiting, Retry-After und Circuit Breaker
- Dashboard, filterbare Ergebnistabelle, CSV- und Excel-Export
- Mock-Modus ohne `EXPERTMED_API_KEY` (Sample-Daten für UI-Tests)

## API-Mapping

| UI | Expertmed-Feld |
|---|---|
| Spezialisierung | `specialization` |
| Additivfach | `additionalspecialization` |
| Ort | `city` |
| Homepage / LinkedIn / ResearchGate / ORCID / Bild / SV | `homepage`, `linkedin`, `researchgate`, `orcid`, `externalphoto`, `expertwitness` |

Nicht in der API (UI deaktiviert bzw. Hinweis): Wikipedia, CV, Bundesland, PLZ. Titel wird nach dem Fetch lokal gefiltert.

## Lokal starten

### Voraussetzungen

- Node.js 22+
- PostgreSQL 16+

### Setup

```bash
cp .env.example .env
# APP_PASSWORD, SESSION_SECRET setzen
# optional: EXPERTMED_API_KEY für Live-API

npm install
npm run db:push
```

Web starten:

```bash
npm run dev      # Web auf Port 3457
```

Optionaler dedizierter Worker (Railway/Produktion empfohlen). Ohne Worker treibt die Job-Seite Checks über `/api/worker/tick` voran, solange das Dashboard offen ist:

```bash
npm run worker
```

Login-Passwort: Wert aus `APP_PASSWORD` (Pflicht, kein Default im Code).
`SESSION_SECRET` und `DATABASE_URL` sind ebenfalls Pflichtvariablen.

### Docker Compose

Set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` and `DATABASE_URL` in `.env` (no defaults in compose), then:

```bash
docker compose up --build
```

Services: `web`, `worker`, `db`.

## Railway

1. PostgreSQL-Plugin anlegen und `DATABASE_URL` verbinden
2. Zwei Services aus demselben Repo:
   - **web**: Startbefehl `npm run start -- -p $PORT` (oder Dockerfile-Default)
   - **worker**: Startbefehl `npm run worker`
3. Variablen setzen: `APP_PASSWORD`, `SESSION_SECRET`, `EXPERTMED_API_KEY`, ggf. Rate-Limit-Overrides

Vor dem ersten Start Migrationen ausführen (`npm run db:push` gegen die Railway-DB) oder einen Release-Command nutzen.

## Sicherheit / Annahmen

- Nur dokumentierte Expertmed-Endpunkte; keine URL-Mutation in der Ärztedatenbank
- SSRF-Schutz (nur http/https, private IPs geblockt, begrenzte Redirects)
- Keine CAPTCHA-/Block-Umgehung; LinkedIn/ResearchGate können häufig `blocked`/`temporary` liefern
- Kleine Testgruppen zuerst; kein automatischer Vollscan

## Status-Taxonomie

`ok`, `redirected`, `broken`, `blocked`, `temporary`, `missing`, `captcha`, `invalid_content`

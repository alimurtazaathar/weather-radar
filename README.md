# Weather-Aware Truck Routing

Compares truck routes for one trip and recommends the safest, based on forecast weather, load weight and travel time.

## Develop

Needs Python 3.15 and Node 24 or later. Copy `.env.example` to `.env` and fill it in.

| Task | Command |
|---|---|
| Install | `make setup` |
| Create the database tables | `make migrate` |
| Run | `make run`, then open http://localhost:5173 |
| Test | `make test` |
| Lint | `make lint` (fix with `make format`) |
| Type check | `make typecheck` |
| Build | `make build` |
| All checks at once | `make check` |

Ports: set `BACKEND_PORT`, `FRONTEND_PORT` or `E2E_PORT` to change them. Tests never call live services or the real database.

## Structure

- `backend/risk`: risk rules and ranking, with no framework or network code
- `backend/planner`: puts a trip plan together: options, Checkpoints, timeline, forecast grid
- `backend/providers`: routing, geocoding and weather clients
- `backend/store`: forecasts kept for an hour and request counts. Every request also works without the database
- `backend/api`: endpoints and the shared error shape (`errors.py`)
- `frontend/src/features`: one folder per part of the page
- `frontend/src/api`: the backend client
- `frontend/e2e`: browser tests with saved responses

## Hosting

One Vercel project with two [Services](https://vercel.com/docs/services), set up in `vercel.json`: `/api/` goes to Django and everything else to the built frontend. It needs only the variables in `.env.example`. Run `make migrate` before deploying a change to the tables.

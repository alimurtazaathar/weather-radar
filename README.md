# Weather-Aware Truck Routing

Compares truck routes for one trip and recommends the safest, based on forecast weather, load weight and travel time.

Enter an origin, destination, departure time and Load. The app then:

- finds up to three distinct truck routes for the total weight
- estimates when the truck reaches each Checkpoint, required Rest Stops included, and checks the forecast for that hour
- rates every Segment of every route from Low to No Travel, and recommends one route with the reason
- shows the weather around the routes for the 48 hours after departure, with a slider that also moves a truck along the route

Terms with a capital letter are defined in `GLOSSARY.md`.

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

## How risk works

Each Checkpoint gets the level of its worst hazard:

| Hazard | Moderate | High | Severe | No Travel |
|---|---|---|---|---|
| Wind, mph | from 25 | from 35 | from 45 | from 55 |
| Rain, in/hr | from 0.10 | from 0.25 | from 0.50 | above 1.00 |
| Snow, in/hr | from 0.5 | from 1.0 | from 2.0 | above 3.0 |

- Anything less is Low.
- With a Load over 30,000 lb, wind from 45 mph is No Travel. Over 40,000 lb, wind from 35 mph is Severe.
- Gusts never change the level. They add a warning from 46 mph and a stronger one from 58 mph.
- If the forecast for any hazard is missing, the Checkpoint is Unknown, never Low. If another hazard is already Severe or No Travel, that level still shows. The heatmap's overall layer works the same way.
- If no Checkpoint has any forecast at all, planning fails with a message instead of a recommendation.

The rules are in `backend/risk/rules.py`. The page only displays their results.

## How ranking works

Routes are compared in this order, and each step only breaks ties in the one before:

1. Fewest No Travel miles
2. Fewest Severe miles, with Unknown miles counted as Severe
3. Fewest High miles
4. Lowest Average Risk over all miles, from 0 for Low to 4 for No Travel, with Unknown as 3
5. Shortest travel time, Rest Stops included

If every route has No Travel miles, the page says "Don't drive now" and names the least dangerous one.

A route that shares more than 80% of its length with a quicker one is dropped. One that takes more than 1.4 times the fastest driving time is labelled Long Detour. If fewer than three routes are left, the app looks for more through points to either side and labels them Generated.

## Assumptions and limits

- **Estimates, not legal advice.** Arrival times and Rest Stops are estimates. Drivers must check their own hours and the actual conditions.
- **Rest Stops** assume a solo driver who starts fully rested: 30 minutes off after 8 hours of driving, and 10 hours off after 11. They are placed by driving time, not at real parking, and weekly limits are not included. A switch turns them off.
- **Wind and light trucks.** The wind rules get stricter as the Load gets heavier, although a light or empty truck can be easier to blow over. Treat the wind levels with extra caution when hauling little or nothing.
- **Shared forecasts.** Places in the same grid cell share the forecast for its center. Cells grow with the trip, so that one trip needs at most about 300 forecasts, and the page shows their size. Local weather can differ, above all on long trips.
- **Not considered:** wind direction, ice, visibility, road closures and better departure times.
- **Range:** places in the contiguous United States, departures up to 7 days ahead, and up to 80,000 lb in total. A trip that lasts longer than 7 days ends in Unknown miles.
- **Shared quotas.** All visitors use the same routing, search and weather accounts. Forecasts are reused for an hour, and each client can plan 10 trips a minute and 100 a day. Without the database there is no reuse and no limit. When a quota runs out, planning fails with a message, or miles without a forecast show as Unknown.

## Structure

- `backend/risk`: risk rules and ranking, with no framework or network code
- `backend/planner`: puts a trip plan together: options, Checkpoints, timeline, forecast grid
- `backend/providers`: routing, geocoding and weather clients
- `backend/store`: forecasts kept for an hour and request counts. Every request also works without the database
- `backend/api`: endpoints and the shared error shape (`errors.py`)
- `frontend/src/features`: one folder per part of the page
- `frontend/src/api`: the backend client
- `frontend/e2e`: browser tests with saved responses. `journey.spec.ts` covers a whole trip from form to slider

## Hosting

One Vercel project with two [Services](https://vercel.com/docs/services), set up in `vercel.json`: `/api/` goes to Django and everything else to the built frontend. It needs only the variables in `.env.example`. Run `make migrate` before deploying a change to the tables.

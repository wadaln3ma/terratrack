# TerraTrack

**Live fleet tracking on a map.** A simulated fleet drives real Riyadh roads. Every position streams
to the browser as it happens, the server raises an alert when a vehicle crosses into or out of a
zone you draw, and any vehicle's recent trip can be replayed.

<p>
  <a href="https://wadaln3ma.github.io/terratrack/"><b>Try the demo</b></a> ·
  <a href="https://github.com/wadaln3ma/terratrack/actions/workflows/ci.yml"><img src="https://github.com/wadaln3ma/terratrack/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
</p>

> The demo on GitHub Pages runs the same simulation in your browser, so it needs no server.
> The full system (ASP.NET Core, PostGIS, SignalR) starts with one command; see [Run it](#run-it).

## What it does

- **Live map:** every vehicle moves smoothly, pointing the way it's driving, with its speed and the zones it's in.
- **Zones and alerts:** draw a zone on the map. The server checks each position against every zone and
  pushes an alert the moment a vehicle enters or leaves.
- **Trip replay:** pick a vehicle and the last 5 minutes, 15 minutes or hour. The track is drawn with
  its distance, duration and top speed, and a marker plays it back at up to 120× speed.
- **Device ingestion:** real trackers can post positions to `POST /api/positions`. They go through
  exactly the same pipeline as the simulator.

## Architecture

```
 Browser: TypeScript, MapLibre GL, SignalR client
     │  REST   /api/vehicles, /api/geofences, /api/events, /api/vehicles/{id}/track
     │  SignalR /hubs/tracking  →  positions, alert, zones
     ▼
 ASP.NET Core 10
     ├─ FleetSimulator     background service: drives the fleet once a second
     ├─ PositionPipeline   validate → store → check zones → broadcast
     ├─ GeofenceMonitor    in-memory prepared geometries, per-vehicle inside/outside state
     └─ RouteProvider      road routes from OSRM, cached; grid-like fallback offline
     ▼
 PostgreSQL 16 + PostGIS  (EF Core 10, Npgsql, NetTopologySuite)
```

Every position, simulated or real, follows the same path: it is validated, written to PostGIS,
checked against the zones, then sent to every connected browser. Swapping the simulator for real
devices only means turning on the ingestion endpoint.

### Design decisions

- **Zone checks run in memory, not in SQL.** Zones are held as NetTopologySuite *prepared*
  geometries, so each check is a fast point-in-polygon test with no database round trip. PostGIS
  stays the system of record, with GiST indexes for spatial queries.
- **No false alerts.** A vehicle's first position sets its state without an event, and a zone drawn
  around a vehicle counts it as already inside. Alerts mean a real crossing.
- **One batch per tick.** Each second's positions are saved in one transaction and sent in one
  SignalR message, so the cost grows with ticks, not with vehicles.
- **The browser animates between fixes.** Positions arrive once a second; markers glide between them
  and turn the short way round.
- **One source of truth.** The fleet, trips and seed zones live in `appsettings.json`. The server
  reads them, and the front end imports the same file for the demo.

### Data model

| Table | Holds | Indexes |
|---|---|---|
| `vehicles` | Fleet register | primary key |
| `positions` | Every GPS fix: `Point(4326)`, speed, heading, time | GiST on the point; (vehicle, time) for history |
| `geofences` | Zones: `Polygon(4326)` | GiST on the polygon |
| `geofence_events` | Each enter and exit | time |

Positions older than 24 hours are deleted every 10 minutes (`Simulator:RetentionHours`).

## Run it

You need Docker.

```bash
docker compose up --build
```

Open <http://localhost:8080>. On the first start the server asks the public
[OSRM](https://project-osrm.org) router for the road routes and keeps them in a volume.

**Optional, recommended once:** save the routes into the repo so neither the server nor the demo
needs OSRM again:

```bash
node scripts/fetch-routes.mjs
```

### Develop

```bash
docker compose up db                          # PostGIS only
dotnet run --project src/TerraTrack.Api       # API on http://localhost:8080
cd web && npm install && npm run dev          # front end with hot reload, proxied to the API
```

`npm run dev -- --open '/?demo'` runs the browser-only demo with no server at all.

### Test

```bash
dotnet test TerraTrack.slnx     # geodesy, routes, zone enter/exit rules, validation, OSRM parsing
cd web && npm test              # the same rules for the browser simulation
```

The reference distances and bearings in both test suites were computed independently.

## API

| Method | Path | |
|---|---|---|
| GET | `/api/vehicles` | Fleet with each vehicle's latest position |
| GET | `/api/geofences` | Zones as coordinate rings |
| POST | `/api/geofences` | `{ "name": "...", "coordinates": [[lon, lat], ...] }`; rejects self-crossing shapes |
| DELETE | `/api/geofences/{id}` | |
| GET | `/api/events?limit=50` | Latest enter and exit events |
| GET | `/api/vehicles/{id}/track?from=&to=` | Track as `[lon, lat, unix ms, km/h]`, up to 24 hours |
| POST | `/api/positions` | For real devices; needs `X-Api-Key` and is off unless `Ingest:ApiKey` is set |

SignalR hub `/hubs/tracking` sends `positions`, `alert` and `zones`.

## Roadmap

- [x] PostGIS schema, Docker Compose
- [x] Fleet simulator on real Riyadh roads
- [x] Live map over SignalR
- [x] Zones: draw, store, detect enter and exit
- [x] Trip history and replay
- [x] Browser demo on GitHub Pages
- [ ] EF Core migrations (the schema is created at start-up for now)
- [ ] Speed and idle alerts, fleet statistics
- [ ] Accounts and per-fleet access

## Built with

C#, ASP.NET Core 10, SignalR, EF Core 10, Npgsql, NetTopologySuite, PostgreSQL 16 + PostGIS,
TypeScript, Vite, MapLibre GL JS, OpenFreeMap tiles, OSRM, xUnit, Vitest, Docker, GitHub Actions.

Map data © OpenStreetMap contributors.

## Licence

MIT

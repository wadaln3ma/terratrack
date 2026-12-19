import { OSRM, TRIPS, VEHICLES, ZONES } from './config';
import { Fleet, LonLat, Walker, fallbackRoute, haversine, inPolygon, parseOsrm, selfIntersects } from './sim';
import type { Alert, Handlers, Live, Source, Track, Zone } from './types';

const KEEP_MS = 2 * 3600_000, PREFILL_S = 30 * 60, ZONES_KEY = 'terratrack:zones', ROUTES_KEY = 'terratrack:routes:v1';

function store<T>(key: string, fallback: T): T {
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : fallback; } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* blocked */ } }

/** Real roads if possible: routes.json shipped with the site, then OSRM, then a grid-like path. */
async function loadRoutes(): Promise<LonLat[][]> {
  const ok = (r: unknown): r is LonLat[][] => Array.isArray(r) && r.length === TRIPS.length && r.every(x => Array.isArray(x) && x.length > 1);
  try { const r = await (await fetch('routes.json')).json(); if (ok(r)) return r; } catch { /* not shipped */ }
  const cached = store<unknown>(ROUTES_KEY, null);
  if (ok(cached)) return cached;
  let all = true;
  const routes = await Promise.all(TRIPS.map(async (t, i) => {
    try {
      await new Promise(r => setTimeout(r, i * 250));
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(`${OSRM}/route/v1/driving/${t.from.join(',')};${t.to.join(',')}?overview=full&geometries=geojson`, { signal: ctl.signal });
      clearTimeout(timer);
      return parseOsrm(await res.json());
    } catch { all = false; return fallbackRoute(t.from, t.to); }
  }));
  if (all) save(ROUTES_KEY, routes);
  return routes;
}

/** The whole back end in the browser, for the GitHub Pages demo. Same fleet, rules and zones. */
export function demoSource(): Source {
  let zones: Zone[] = store(ZONES_KEY, ZONES.map((z, i) => ({ id: i + 1, ...z })));
  const history = new Map<number, [number, number, number, number][]>();   // vehicle → [lon, lat, ms, km/h]
  const latest = new Map<number, Live>();
  const inside = new Map<number, Set<number>>();
  const alerts: Alert[] = [];
  let handlers: Handlers | null = null;
  const name = (id: number) => VEHICLES.find(v => v.id === id)?.name ?? `Vehicle ${id}`;

  function ingest(states: ReturnType<Fleet['step']>, ms: number, live: boolean) {
    const batch: Live[] = [];
    for (const s of states) {
      const now = new Set(zones.filter(z => inPolygon([s.lon, s.lat], z.coordinates)).map(z => z.id));
      const before = inside.get(s.id);
      if (before) {
        for (const z of zones) {
          const type = now.has(z.id) && !before.has(z.id) ? 'enter' : !now.has(z.id) && before.has(z.id) ? 'exit' : null;
          if (!type) continue;
          const a: Alert = { vehicleId: s.id, vehicleName: name(s.id), geofenceId: z.id, geofenceName: z.name, type, at: new Date(ms).toISOString() };
          alerts.unshift(a);
          if (live) handlers?.alert(a);
        }
      }
      inside.set(s.id, now);
      const h = history.get(s.id) ?? [];
      h.push([s.lon, s.lat, ms, s.speedKmh]);
      while (h.length && h[0][2] < ms - KEEP_MS) h.shift();
      history.set(s.id, h);
      const l: Live = { vehicleId: s.id, lon: s.lon, lat: s.lat, speedKmh: s.speedKmh, heading: s.heading, recordedAt: new Date(ms).toISOString(), inside: [...now].sort((a, b) => a - b) };
      latest.set(s.id, l); batch.push(l);
    }
    alerts.length = Math.min(alerts.length, 500);
    if (live) handlers?.positions(batch);
  }

  return {
    mode: 'demo',
    async start(h) {
      handlers = h;
      h.status('connecting');
      const fleet = new Fleet((await loadRoutes()).map(r => new Walker(r)), VEHICLES);
      // Fill the last half hour at once, so replay and alerts have something to show.
      const t0 = Date.now() - PREFILL_S * 1000;
      for (let i = 0; i < PREFILL_S; i++) ingest(fleet.step(1), t0 + i * 1000, false);
      h.status('live');
      setInterval(() => ingest(fleet.step(1), Date.now(), true), 1000);
    },
    vehicles: async () => VEHICLES.map(({ id, name, type, color }) => ({ id, name, type, color, last: latest.get(id) ?? null })),
    zones: async () => zones,
    async createZone(zname, coordinates) {
      if (!zname.trim() || zname.length > 80) throw new Error('Give the zone a name of up to 80 characters.');
      if (coordinates.length < 3) throw new Error('A zone needs at least three corners.');
      if (selfIntersects(coordinates)) throw new Error("The zone's edges cross each other. Place the corners in order around the edge.");
      const z: Zone = { id: Math.max(0, ...zones.map(x => x.id)) + 1, name: zname.trim(), coordinates };
      zones = [...zones, z]; save(ZONES_KEY, zones);
      // Like the server: vehicles already inside a new zone count as inside, with no event.
      for (const [id, l] of latest) if (inPolygon([l.lon, l.lat], z.coordinates)) inside.get(id)?.add(z.id);
      handlers?.zonesChanged();
      return z;
    },
    async deleteZone(id) {
      zones = zones.filter(z => z.id !== id); save(ZONES_KEY, zones);
      for (const s of inside.values()) s.delete(id);
      for (let i = alerts.length - 1; i >= 0; i--) if (alerts[i].geofenceId === id) alerts.splice(i, 1);
      handlers?.zonesChanged();
    },
    alerts: async limit => alerts.slice(0, limit),
    async track(vehicleId, from, to): Promise<Track> {
      const points = (history.get(vehicleId) ?? []).filter(p => p[2] >= from && p[2] <= to);
      let d = 0;
      for (let i = 1; i < points.length; i++) d += haversine([points[i - 1][0], points[i - 1][1]], [points[i][0], points[i][1]]);
      return {
        vehicleId, points, distanceM: Math.round(d * 10) / 10,
        durationS: points.length > 1 ? (points[points.length - 1][2] - points[0][2]) / 1000 : 0,
        maxSpeedKmh: points.reduce((m, p) => Math.max(m, p[3]), 0),
      };
    },
  };
}

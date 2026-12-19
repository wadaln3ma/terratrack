/** The same simulation logic as the server (Services/*.cs), so the browser demo behaves identically. */

export type LonLat = [number, number];
export const EARTH_RADIUS = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversine(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a: LonLat, b: LonLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export class Walker {
  readonly pts: LonLat[];
  private cum: number[];
  constructor(points: LonLat[]) {
    const pts: LonLat[] = [];
    for (const p of points) if (!pts.length || haversine(pts[pts.length - 1], p) > 0.01) pts.push(p);
    if (pts.length < 2) throw new Error('A route needs at least two distinct points.');
    this.pts = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + haversine(pts[i - 1], pts[i]));
  }
  get length() { return this.cum[this.cum.length - 1]; }
  at(distance: number): { lon: number; lat: number; heading: number } {
    const d = Math.min(Math.max(distance, 0), this.length), c = this.cum;
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= d) lo = m; else hi = m; }
    const seg = c[lo + 1] - c[lo], f = seg > 0 ? (d - c[lo]) / seg : 0, a = this.pts[lo], b = this.pts[lo + 1];
    return { lon: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, heading: bearing(a, b) };
  }
}

/** East–west then north–south, like a street grid, in steps of at most 100 m. */
export function fallbackRoute(from: LonLat, to: LonLat): LonLat[] {
  const corner: LonLat = [to[0], from[1]], pts: LonLat[] = [];
  const leg = (a: LonLat, b: LonLat, last: boolean) => {
    const n = Math.max(1, Math.ceil(haversine(a, b) / 100));
    for (let i = 0; i < n + (last ? 1 : 0); i++) pts.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  };
  leg(from, corner, false); leg(corner, to, true);
  return pts;
}

export function parseOsrm(json: unknown): LonLat[] {
  const r = json as { code?: string; routes?: { geometry: { coordinates: LonLat[] } }[] };
  if (r.code !== 'Ok' || !r.routes?.length) throw new Error(`OSRM answered ${r.code}`);
  const c = r.routes[0].geometry.coordinates;
  if (c.length < 2) throw new Error('OSRM returned an empty route');
  return c.map(p => [p[0], p[1]]);
}

/** Ray casting. Points exactly on an edge may fall either way, which is fine for a geofence. */
export function inPolygon(p: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when the ring's edges cross each other (a bow-tie). */
export function selfIntersects(ring: LonLat[]): boolean {
  const n = ring.length, cross = (o: LonLat, a: LonLat, b: LonLat) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
    const a = ring[i], b = ring[(i + 1) % n], c = ring[j], d = ring[(j + 1) % n];
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
  }
  return false;
}

export interface CarState { id: number; lon: number; lat: number; speedKmh: number; heading: number }

/** Mirrors Fleet.cs: gentle acceleration, harder braking, changes of pace and stops at lights. */
export class Fleet {
  private cars: { id: number; route: Walker; at: number; dir: number; speed: number; target: number; stopFor: number }[];
  constructor(routes: Walker[], vehicles: { id: number; trip: number }[], private rnd: () => number = Math.random) {
    if (!routes.length) throw new Error('No routes to drive.');
    this.cars = vehicles.map(v => {
      const route = routes[((v.trip % routes.length) + routes.length) % routes.length];
      return { id: v.id, route, at: rnd() * route.length, dir: rnd() < 0.5 ? 1 : -1, speed: 0, target: 40 + rnd() * 50, stopFor: 0 };
    });
  }
  step(s: number): CarState[] {
    return this.cars.map(c => {
      if (c.stopFor > 0) { c.stopFor -= s; c.speed = Math.max(0, c.speed - 25 * s); }
      else {
        if (this.rnd() < 0.008 * s) c.stopFor = 15 + this.rnd() * 45;
        if (this.rnd() < 0.02 * s) c.target = 40 + this.rnd() * 50;
        c.speed += Math.min(Math.max(c.target - c.speed, -20 * s), 8 * s);
      }
      c.at += (c.dir * c.speed * s) / 3.6;
      if (c.at >= c.route.length) { c.at = c.route.length; c.dir = -1; } else if (c.at <= 0) { c.at = 0; c.dir = 1; }
      const p = c.route.at(c.at);
      return { id: c.id, lon: p.lon, lat: p.lat, speedKmh: Math.round(c.speed * 10) / 10, heading: Math.round(((c.dir < 0 ? p.heading + 180 : p.heading) % 360) * 10) / 10 };
    });
  }
}

/** A seeded generator, for repeatable tests. */
export function mulberry32(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

import { describe, expect, it } from 'vitest';
import { Fleet, Walker, bearing, fallbackRoute, haversine, inPolygon, mulberry32, parseOsrm, selfIntersects, LonLat } from './sim';

// Same reference values as the C# tests (computed independently in Python).
describe('geodesy', () => {
  it('haversine', () => {
    expect(haversine([46.6753, 24.7136], [39.1925, 21.4858])).toBeCloseTo(845101.919, 2);
    expect(haversine([0, 0], [1, 0])).toBeCloseTo(111195.08, 2);
  });
  it('bearing', () => {
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(0, 9);
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90, 9);
    expect(bearing([0, 0], [-1, 0])).toBeCloseTo(270, 9);
    expect(bearing([46.6753, 24.7136], [39.1925, 21.4858])).toBeCloseTo(246.3796, 3);
  });
});

describe('routes', () => {
  const east = new Walker([[0, 0], [1, 0]]);
  it('walks by distance', () => {
    const p = east.at(east.length / 2);
    expect(p.lon).toBeCloseTo(0.5, 9); expect(p.heading).toBeCloseTo(90, 6);
    expect(east.at(-5).lon).toBe(0); expect(east.at(1e9).lon).toBe(1);
  });
  it('drops repeated points', () => {
    expect(new Walker([[0, 0], [0, 0], [1, 0]]).length).toBeCloseTo(east.length, 6);
    expect(() => new Walker([[5, 5], [5, 5]])).toThrow();
  });
  it('parses OSRM', () => {
    expect(parseOsrm({ code: 'Ok', routes: [{ geometry: { coordinates: [[46.6, 24.7], [46.61, 24.71]] } }] })).toHaveLength(2);
    expect(() => parseOsrm({ code: 'NoRoute', routes: [] })).toThrow();
  });
  it('fallback takes short steps from start to end', () => {
    const r = fallbackRoute([46.67, 24.71], [46.64, 24.76]);
    expect(r[0]).toEqual([46.67, 24.71]);
    expect(r[r.length - 1][0]).toBeCloseTo(46.64, 9); expect(r[r.length - 1][1]).toBeCloseTo(24.76, 9);
    for (let i = 1; i < r.length; i++) expect(haversine(r[i - 1], r[i])).toBeLessThan(101);
  });
});

describe('zones', () => {
  const sq: LonLat[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  it('point in polygon', () => {
    expect(inPolygon([0.5, 0.5], sq)).toBe(true);
    expect(inPolygon([1.5, 0.5], sq)).toBe(false);
    expect(inPolygon([0.5, -0.1], sq)).toBe(false);
  });
  it('spots a bow-tie', () => {
    expect(selfIntersects(sq)).toBe(false);
    expect(selfIntersects([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(true);
  });
});

describe('fleet', () => {
  it('stays on its route at city speeds for an hour', () => {
    const route = new Walker(fallbackRoute([46.67, 24.71], [46.64, 24.76]));
    const fleet = new Fleet([route], [{ id: 1, trip: 0 }, { id: 2, trip: 0 }, { id: 3, trip: 7 }], mulberry32(42));
    let stopped = 0, moving = 0;
    for (let t = 0; t < 3600; t++) for (const s of fleet.step(1)) {
      expect(s.speedKmh).toBeGreaterThanOrEqual(0); expect(s.speedKmh).toBeLessThanOrEqual(90);
      expect(s.lon).toBeGreaterThanOrEqual(46.64 - 1e-9); expect(s.lon).toBeLessThanOrEqual(46.67 + 1e-9);
      expect(s.lat).toBeGreaterThanOrEqual(24.71 - 1e-9); expect(s.lat).toBeLessThanOrEqual(24.76 + 1e-9);
      if (s.speedKmh === 0) stopped++; else moving++;
    }
    // Vehicles stop now and then, but mostly drive.
    expect(stopped).toBeGreaterThan(0); expect(moving / (moving + stopped)).toBeGreaterThan(0.6);
  });
});

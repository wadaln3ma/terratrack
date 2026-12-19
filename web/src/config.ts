// One source of truth: the browser demo drives the same fleet, trips and zones as the server.
import settings from '../../src/TerraTrack.Api/appsettings.json';

const sim = settings.Simulator;
export const VEHICLES = sim.Vehicles.map((v, i) => ({ id: i + 1, name: v.Name, type: v.Type, color: v.Color, trip: v.Trip }));
export const TRIPS = sim.Trips.map(t => ({ name: t.Name, from: t.From as [number, number], to: t.To as [number, number] }));
export const ZONES = sim.Zones.map(z => ({
  name: z.Name,
  coordinates: Array.from({ length: z.Coordinates.length / 2 }, (_, i) => [z.Coordinates[2 * i], z.Coordinates[2 * i + 1]] as [number, number]),
}));
export const OSRM = sim.Osrm;

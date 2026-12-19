export interface Vehicle { id: number; name: string; type: string; color: string }
export interface Live {
  vehicleId: number; lon: number; lat: number; speedKmh: number; heading: number;
  recordedAt: string; inside: number[];
}
export interface Zone { id: number; name: string; coordinates: [number, number][] }
export interface Alert {
  vehicleId: number; vehicleName: string; geofenceId: number; geofenceName: string;
  type: 'enter' | 'exit'; at: string;
}
/** points: [lon, lat, unix ms, km/h] */
export interface Track { vehicleId: number; points: [number, number, number, number][]; distanceM: number; durationS: number; maxSpeedKmh: number }

export interface Handlers {
  positions(p: Live[]): void;
  alert(a: Alert): void;
  zonesChanged(): void;
  status(s: 'connecting' | 'live' | 'reconnecting' | 'offline'): void;
}

/** Where the data comes from: the real server, or a simulation running in this browser. */
export interface Source {
  mode: 'live' | 'demo';
  start(h: Handlers): Promise<void>;
  vehicles(): Promise<(Vehicle & { last: Live | null })[]>;
  zones(): Promise<Zone[]>;
  createZone(name: string, coordinates: [number, number][]): Promise<Zone>;
  deleteZone(id: number): Promise<void>;
  alerts(limit: number): Promise<Alert[]>;
  track(vehicleId: number, fromMs: number, toMs: number): Promise<Track>;
}

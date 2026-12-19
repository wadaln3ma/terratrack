import * as signalR from '@microsoft/signalr';
import type { Source } from './types';

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const b = await r.json();
      msg = b.errors ? Object.values(b.errors as Record<string, string[]>).flat().join(' ') : b.title ?? msg;
    } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return (r.status === 204 ? undefined : await r.json()) as T;
}

/** The real thing: REST for queries, SignalR for the live stream. */
export function liveSource(): Source {
  return {
    mode: 'live',
    async start(h) {
      const conn = new signalR.HubConnectionBuilder()
        .withUrl('/hubs/tracking')
        .withAutomaticReconnect([0, 2000, 5000, 10000, 20000])
        .configureLogging(signalR.LogLevel.Warning)
        .build();
      conn.on('positions', h.positions);
      conn.on('alert', h.alert);
      conn.on('zones', h.zonesChanged);
      conn.onreconnecting(() => h.status('reconnecting'));
      conn.onreconnected(() => { h.status('live'); h.zonesChanged(); });
      conn.onclose(() => h.status('offline'));
      h.status('connecting');
      for (let attempt = 0; ; attempt++) {
        try { await conn.start(); h.status('live'); return; }
        catch { h.status('offline'); await new Promise(r => setTimeout(r, Math.min(10000, 1000 * 2 ** attempt))); }
      }
    },
    vehicles: () => json('/api/vehicles'),
    zones: () => json('/api/geofences'),
    createZone: (name, coordinates) => json('/api/geofences', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, coordinates }),
    }),
    deleteZone: id => json(`/api/geofences/${id}`, { method: 'DELETE' }),
    alerts: limit => json(`/api/events?limit=${limit}`),
    track: (id, from, to) => json(`/api/vehicles/${id}/track?from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`),
  };
}

import { GeoJSONSource, LngLatBounds, Map as MapLibre, NavigationControl, setWorkerUrl, type LngLatBoundsLike, type MapMouseEvent, type StyleSpecification } from 'maplibre-gl';
// MapLibre 6 draws in a web worker; ship its file with the build and say where it is.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { demoSource } from './demo';
import { liveSource } from './live';
import type { Alert, Live, Source, Track, Vehicle, Zone } from './types';

/* ---------- setup ---------- */
setWorkerUrl(workerUrl);
const params = new URLSearchParams(location.search);
const source: Source = import.meta.env.MODE === 'demo' || params.has('demo') ? demoSource() : liveSource();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BLANK: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#ece9e4' } }] };
const STYLE = params.get('style') === 'blank' ? BLANK : 'https://tiles.openfreemap.org/styles/positron';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const clock = (t: number | string) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

type Motion = { from: Live; to: Live; t: number };
const S = {
  vehicles: new Map<number, Vehicle>(),
  motion: new Map<number, Motion>(),
  zones: [] as Zone[],
  alerts: [] as Alert[],
  unseen: 0,
  tab: 'fleet' as 'fleet' | 'zones' | 'alerts',
  selected: null as number | null,
  drawing: null as null | { corners: [number, number][]; error: string },
  replay: null as null | { track: Track; t: number; playing: boolean; rate: number; window: number },
  follow: false,
};

$('#mode').textContent = source.mode === 'demo' ? 'Demo: the fleet is simulated in your browser' : '';
$('#mode').hidden = source.mode !== 'demo';

function hasWebGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
// Without WebGL there is no map, but the fleet list, zones and alerts still work.
const map = hasWebGL()
  ? new MapLibre({ container: 'map', style: STYLE, center: [46.68, 24.77], zoom: 10.4, attributionControl: { compact: true } })
  : null;
if (!map) $('#map').innerHTML = "<p class='nomap'>This browser can't draw the map because WebGL is turned off. The fleet list, zones and alerts still work.</p>";
// If the base map hasn't arrived after 8 s, carry on over a plain background.
let styleLoaded = false;
const styleTimer = window.setTimeout(() => { if (map && !styleLoaded) map.setStyle(BLANK); }, 8000);
if (params.has('debug')) Object.assign(window, { map });
map?.addControl(new NavigationControl({ showCompass: true }), 'top-right');

/* ---------- map layers ---------- */
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
const src = (id: string) => map?.getSource(id) as GeoJSONSource | undefined;

function arrowIcon(): ImageData {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(32, 6); g.lineTo(54, 56); g.lineTo(32, 44); g.lineTo(10, 56); g.closePath(); g.fill();
  return g.getImageData(0, 0, s, s);
}

map?.on('style.load', () => {
  if (!map) return;
  styleLoaded = true;
  clearTimeout(styleTimer);
  const glyphs = !!map.getStyle().glyphs;
  if (!map.hasImage('arrow')) map.addImage('arrow', arrowIcon(), { sdf: true, pixelRatio: 2 });
  for (const id of ['zones', 'track', 'draw', 'vehicles', 'head']) map.addSource(id, { type: 'geojson', data: fc([]) });

  map.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': '#e8401c', 'fill-opacity': 0.1 } });
  map.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': '#c2330f', 'line-width': 2, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'track-line', type: 'line', source: 'track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-opacity': 0.75 } });
  map.addLayer({ id: 'draw-line', type: 'line', source: 'draw', paint: { 'line-color': '#2a1530', 'line-width': 2.5, 'line-dasharray': [1.5, 1.5] } });
  map.addLayer({ id: 'draw-pts', type: 'circle', source: 'draw', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': '#2a1530', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'veh-halo', type: 'circle', source: 'vehicles', paint: {
    'circle-radius': ['case', ['get', 'sel'], 17, 12], 'circle-color': '#fff',
    'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['case', ['get', 'sel'], 4, 2.5],
  } });
  map.addLayer({ id: 'veh-arrow', type: 'symbol', source: 'vehicles', layout: {
    'icon-image': 'arrow', 'icon-size': ['case', ['get', 'sel'], 0.62, 0.46], 'icon-rotate': ['get', 'heading'],
    'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
  }, paint: { 'icon-color': ['get', 'color'] } });
  map.addLayer({ id: 'head', type: 'circle', source: 'head', paint: { 'circle-radius': 9, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
  if (glyphs) {
    map.addLayer({ id: 'zones-label', type: 'symbol', source: 'zones', layout: { 'text-field': ['get', 'name'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#a32a0c', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    map.addLayer({ id: 'veh-label', type: 'symbol', source: 'vehicles', layout: { 'text-field': ['get', 'name'], 'text-size': 12, 'text-offset': [0, 1.7], 'text-anchor': 'top', 'text-font': ['Noto Sans Bold'], 'text-optional': true }, paint: { 'text-color': '#2a1530', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
  }

  setZones(S.zones);
  drawPreview();
  map.setPadding(panelPadding());
});

map?.on('click', (e: MapMouseEvent) => {
  if (S.drawing) { S.drawing.corners.push([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]); S.drawing.error = ''; drawPreview(); renderZones(); return; }
  const hit = map!.queryRenderedFeatures(e.point, { layers: ['veh-halo', 'veh-arrow'] })[0];
  if (hit) select(Number(hit.properties!.id));
});
for (const l of ['veh-halo', 'veh-arrow']) {
  map?.on('mouseenter', l, () => { if (!S.drawing) map!.getCanvas().style.cursor = 'pointer'; });
  map?.on('mouseleave', l, () => { if (!S.drawing) map!.getCanvas().style.cursor = ''; });
}


/* ---------- data flow ---------- */
async function boot() {
  const [vehicles, zones, alerts] = await Promise.all([source.vehicles(), source.zones(), source.alerts(50)])
    .catch(() => [[], [], []] as [Awaited<ReturnType<Source['vehicles']>>, Zone[], Alert[]]);
  setFleet(vehicles);
  setZones(zones);
  S.alerts = [...alerts];
  renderAll();
  await source.start({
    positions: onPositions,
    alert: a => { S.alerts.unshift(a); S.alerts.length = Math.min(S.alerts.length, 200); if (S.tab !== 'alerts') S.unseen++; toast(a); renderAlerts(); renderTabs(); },
    zonesChanged: async () => { setZones(await source.zones()); renderZones(); },
    status,
  });
  // The demo only knows its fleet once it has started.
  if (!S.vehicles.size || source.mode === 'demo') { setFleet(await source.vehicles()); setZones(await source.zones()); S.alerts = await source.alerts(50); renderAll(); }
}

function setFleet(list: (Vehicle & { last: Live | null })[]) {
  for (const v of list) {
    S.vehicles.set(v.id, { id: v.id, name: v.name, type: v.type, color: v.color });
    if (v.last) S.motion.set(v.id, { from: v.last, to: v.last, t: 0 });
  }
}
function setZones(z: Zone[]) {
  S.zones = z;
  src('zones')?.setData(fc(z.map(x => ({ type: 'Feature', properties: { id: x.id, name: x.name }, geometry: { type: 'Polygon', coordinates: [close(x.coordinates)] } }))));
}
const close = (c: [number, number][]) => (c.length && (c[0][0] !== c[c.length - 1][0] || c[0][1] !== c[c.length - 1][1]) ? [...c, c[0]] : c);

function onPositions(batch: Live[]) {
  const now = performance.now();
  for (const p of batch) {
    const m = S.motion.get(p.vehicleId);
    S.motion.set(p.vehicleId, { from: m ? current(m, now) : p, to: p, t: now });
  }
  updateFleetRows();
  if (S.follow && S.selected !== null) { const m = S.motion.get(S.selected); if (m) map?.easeTo({ center: [m.to.lon, m.to.lat], duration: 900 }); }
}

function status(s: string) {
  const el = $('#status');
  el.dataset.s = s;
  el.textContent = { connecting: 'Connecting…', live: 'Live', reconnecting: 'Reconnecting…', offline: 'Offline, retrying' }[s] ?? s;
}

/* ---------- animation ---------- */
const STEP_MS = 1000;
function lerpAngle(a: number, b: number, f: number) { const d = ((b - a + 540) % 360) - 180; return (a + d * f + 360) % 360; }
function current(m: Motion, now: number): Live {
  const f = reduceMotion ? 1 : Math.min(1, (now - m.t) / STEP_MS);
  return { ...m.to, lon: m.from.lon + (m.to.lon - m.from.lon) * f, lat: m.from.lat + (m.to.lat - m.from.lat) * f, heading: lerpAngle(m.from.heading, m.to.heading, f) };
}

let lastFrame = performance.now();
function frame(now: number) {
  const dt = now - lastFrame; lastFrame = now;
  const vs = src('vehicles');
  if (vs) vs.setData(fc([...S.motion].map(([id, m]) => {
    const p = current(m, now), v = S.vehicles.get(id);
    return { type: 'Feature', properties: { id, name: v?.name ?? '', color: v?.color ?? '#555', heading: p.heading, sel: id === S.selected }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
  })));
  const r = S.replay;
  if (r && r.track.points.length > 1) {
    const pts = r.track.points, span = pts[pts.length - 1][2] - pts[0][2];
    if (r.playing) { r.t = Math.min(span, r.t + dt * r.rate); if (r.t >= span) { r.playing = false; renderReplayControls(); } }
    const at = pts[0][2] + r.t;
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][2] <= at) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[hi], f = b[2] > a[2] ? Math.min(1, Math.max(0, (at - a[2]) / (b[2] - a[2]))) : 0;
    const lon = a[0] + (b[0] - a[0]) * f, lat = a[1] + (b[1] - a[1]) * f, speed = a[3] + (b[3] - a[3]) * f;
    src('head')?.setData(fc([{ type: 'Feature', properties: { color: S.vehicles.get(r.track.vehicleId)?.color ?? '#555' }, geometry: { type: 'Point', coordinates: [lon, lat] } }]));
    const slider = document.getElementById('rp-slider') as HTMLInputElement | null;
    if (slider && document.activeElement !== slider) slider.value = String(Math.round(r.t));
    const lab = document.getElementById('rp-time');
    if (lab) lab.textContent = `${clock(at)} · ${Math.round(speed)} km/h`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- panel ---------- */
function renderAll() { renderTabs(); renderFleet(); renderZones(); renderAlerts(); }

function renderTabs() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    const t = b.dataset.tab!;
    b.setAttribute('aria-selected', String(S.tab === t));
    const count = t === 'fleet' ? S.vehicles.size : t === 'zones' ? S.zones.length : S.unseen;
    b.querySelector('b')!.textContent = count ? String(count) : '';
    b.querySelector('b')!.className = t === 'alerts' && S.unseen ? 'hot' : '';
  }
  for (const p of document.querySelectorAll<HTMLElement>('[data-pane]')) p.hidden = p.dataset.pane !== S.tab;
}
document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b => b.addEventListener('click', () => {
  S.tab = b.dataset.tab as typeof S.tab;
  if (S.tab === 'alerts') S.unseen = 0;
  if (S.tab !== 'zones' && S.drawing) stopDrawing();
  renderTabs();
}));

const zoneNames = (ids: number[]) => ids.map(id => S.zones.find(z => z.id === id)?.name).filter(Boolean) as string[];

function renderFleet() {
  const list = [...S.vehicles.values()].sort((a, b) => a.name.localeCompare(b.name));
  $('#fleet').innerHTML = list.map(v => `
    <li data-id="${v.id}" class="${v.id === S.selected ? 'sel' : ''}">
      <button class="row" aria-expanded="${v.id === S.selected}">
        <i style="background:${esc(v.color)}"></i>
        <span class="nm"><b>${esc(v.name)}</b><small>${esc(v.type)}</small></span>
        <span class="spd"></span>
      </button>
      <div class="chips"></div>
      ${v.id === S.selected ? detail(v) : ''}
    </li>`).join('');
  $('#fleet').querySelectorAll<HTMLButtonElement>('.row').forEach(b => b.addEventListener('click', () => {
    const id = Number(b.closest('li')!.dataset.id);
    select(S.selected === id ? null : id);
  }));
  bindDetail();
  updateFleetRows();
}

function detail(v: Vehicle) {
  return `<div class="detail">
    <label class="check"><input type="checkbox" id="follow" ${S.follow ? 'checked' : ''}> Follow on the map</label>
    <p class="lbl">Replay the trip from the last</p>
    <div class="seg">${[[5, '5 min'], [15, '15 min'], [60, '1 hour']].map(([m, t]) => `<button data-win="${m}" aria-pressed="${S.replay?.window === m}">${t}</button>`).join('')}</div>
    <div id="replay">${S.replay ? '' : `<p class="note">The ${esc(v.name.toLowerCase())}'s track appears on the map with a marker you can play back.</p>`}</div>
  </div>`;
}

function bindDetail() {
  document.getElementById('follow')?.addEventListener('change', e => { S.follow = (e.target as HTMLInputElement).checked; });
  document.querySelectorAll<HTMLButtonElement>('[data-win]').forEach(b => b.addEventListener('click', () => replay(Number(b.dataset.win))));
  renderReplayControls();
}

function updateFleetRows() {
  for (const li of document.querySelectorAll<HTMLElement>('#fleet li')) {
    const m = S.motion.get(Number(li.dataset.id));
    const spd = li.querySelector('.spd')!, chips = li.querySelector('.chips')!;
    if (!m) { spd.textContent = 'No signal'; continue; }
    const p = m.to, moving = p.speedKmh > 1;
    spd.innerHTML = moving ? `<b>${Math.round(p.speedKmh)}</b> km/h` : '<b class="stop">Stopped</b>';
    const names = zoneNames(p.inside);
    chips.innerHTML = names.map(n => `<span>In ${esc(n)}</span>`).join('');
  }
}

function select(id: number | null) {
  if (id !== S.selected) clearReplay();
  S.selected = id;
  S.follow = false;
  renderFleet();
  if (S.tab !== 'fleet') { S.tab = 'fleet'; renderTabs(); }
  const m = id !== null ? S.motion.get(id) : null;
  if (m) map?.easeTo({ center: [m.to.lon, m.to.lat], zoom: Math.max(map.getZoom(), 13), duration: reduceMotion ? 0 : 800 });
  document.querySelector(`#fleet li[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}

/** The map's own padding marks the part the panel covers, so centring and fitting use the visible part. */
function panelPadding() {
  const p = $('#panel').getBoundingClientRect(), wide = innerWidth > 760;
  return wide ? { left: p.right, top: 0, right: 0, bottom: 0 } : { left: 0, right: 0, top: 0, bottom: Math.max(0, innerHeight - p.top) };
}
addEventListener('resize', () => map?.setPadding(panelPadding()));

/* ---------- replay ---------- */
async function replay(minutes: number) {
  if (S.selected === null) return;
  const to = Date.now(), id = S.selected;
  const box = $('#replay');
  box.innerHTML = '<p class="note">Loading the track…</p>';
  try {
    const track = await source.track(id, to - minutes * 60_000, to);
    if (S.selected !== id) return;
    if (track.points.length < 2) { clearReplay(); box.innerHTML = '<p class="note">No positions in that window yet.</p>'; return; }
    S.replay = { track, t: 0, playing: !reduceMotion, rate: 30, window: minutes };
    const color = S.vehicles.get(id)?.color ?? '#555';
    src('track')?.setData(fc([{ type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: track.points.map(p => [p[0], p[1]]) } }]));
    const b = track.points.reduce((acc, p) => acc.extend([p[0], p[1]]), new LngLatBounds([track.points[0][0], track.points[0][1]], [track.points[0][0], track.points[0][1]]));
    map?.fitBounds(b as LngLatBoundsLike, { padding: 40, maxZoom: 15, duration: reduceMotion ? 0 : 900 });
    document.querySelectorAll('[data-win]').forEach(x => x.setAttribute('aria-pressed', String(Number((x as HTMLElement).dataset.win) === minutes)));
    renderReplayControls();
  } catch (e) { box.innerHTML = `<p class="err">${esc((e as Error).message)}</p>`; }
}

function renderReplayControls() {
  const box = document.getElementById('replay'), r = S.replay;
  if (!box || !r) return;
  const pts = r.track.points, span = pts[pts.length - 1][2] - pts[0][2];
  box.innerHTML = `
    <dl class="stats"><div><dt>Distance</dt><dd>${km(r.track.distanceM)}</dd></div><div><dt>Time</dt><dd>${Math.round(r.track.durationS / 60)} min</dd></div><div><dt>Top speed</dt><dd>${Math.round(r.track.maxSpeedKmh)} km/h</dd></div></dl>
    <div class="player">
      <button id="rp-play" aria-label="${r.playing ? 'Pause' : 'Play'}">${r.playing ? '❚❚' : '▶'}</button>
      <input id="rp-slider" type="range" min="0" max="${span}" step="1000" value="${Math.round(r.t)}" aria-label="Replay position">
    </div>
    <div class="player-foot"><span id="rp-time"></span>
      <label>Speed <select id="rp-rate">${[10, 30, 60, 120].map(x => `<option value="${x}" ${x === r.rate ? 'selected' : ''}>${x}×</option>`).join('')}</select></label>
      <button class="link" id="rp-clear">Clear</button></div>`;
  $('#rp-play').onclick = () => { if (r.t >= span) r.t = 0; r.playing = !r.playing; renderReplayControls(); };
  $<HTMLInputElement>('#rp-slider').oninput = e => { r.t = Number((e.target as HTMLInputElement).value); r.playing = false; $('#rp-play').textContent = '▶'; };
  $<HTMLSelectElement>('#rp-rate').onchange = e => { r.rate = Number((e.target as HTMLSelectElement).value); };
  $('#rp-clear').onclick = () => { clearReplay(); renderFleet(); };
}

function clearReplay() {
  S.replay = null;
  src('track')?.setData(fc([]));
  src('head')?.setData(fc([]));
}

/* ---------- zones ---------- */
let draftName = '';
function renderZones() {
  const d = S.drawing;
  $('#zones').innerHTML = d ? `
    <div class="drawing">
      <p><b>Tap the map to place corners.</b> ${d.corners.length} placed${d.corners.length < 3 ? `, ${3 - d.corners.length} more needed` : ''}.</p>
      <label class="field"><span>Zone name</span><input id="zone-name" maxlength="80" placeholder="e.g. North warehouse" autocomplete="off"></label>
      ${d.error ? `<p class="err">${esc(d.error)}</p>` : ''}
      <div class="btns"><button id="zone-save" ${d.corners.length < 3 ? 'disabled' : ''}>Save zone</button>
      <button class="ghost" id="zone-undo" ${d.corners.length ? '' : 'disabled'}>Undo corner</button><button class="ghost" id="zone-cancel">Cancel</button></div>
    </div>` : `
    <p class="note">The server checks every position against these zones and raises an alert when a vehicle crosses an edge.</p>
    <ul class="zl">${S.zones.map(z => `<li><button class="zrow" data-z="${z.id}"><b>${esc(z.name)}</b><small>${insideCount(z.id)}</small></button>
      <button class="ghost del" data-del="${z.id}" aria-label="Delete ${esc(z.name)}">Delete</button></li>`).join('') || '<li class="note">No zones yet.</li>'}</ul>
    <button id="zone-new">Draw a new zone</button>`;

  if (d) {
    const name = $<HTMLInputElement>('#zone-name');
    name.value = draftName;
    name.oninput = () => { draftName = name.value; };
    $('#zone-save').onclick = saveZone;
    $('#zone-undo').onclick = () => { d.corners.pop(); drawPreview(); renderZones(); };
    $('#zone-cancel').onclick = stopDrawing;
    name.onkeydown = e => { if (e.key === 'Enter' && d.corners.length >= 3) saveZone(); };
  } else {
    $('#zone-new').onclick = () => { S.drawing = { corners: [], error: '' }; draftName = ''; if (map) map.getCanvas().style.cursor = 'crosshair'; renderZones(); };
    document.querySelectorAll<HTMLButtonElement>('[data-z]').forEach(b => b.onclick = () => {
      const z = S.zones.find(x => x.id === Number(b.dataset.z)); if (!z) return;
      const bb = z.coordinates.reduce((acc, c) => acc.extend(c), new LngLatBounds(z.coordinates[0], z.coordinates[0]));
      map?.fitBounds(bb, { padding: 40, maxZoom: 15, duration: reduceMotion ? 0 : 700 });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(b => b.onclick = async () => {
      if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Confirm delete'; b.classList.add('danger'); return; }
      try { await source.deleteZone(Number(b.dataset.del)); setZones(await source.zones()); renderZones(); renderTabs(); }
      catch (e) { b.textContent = (e as Error).message; }
    });
  }
  renderTabs();
}
const insideCount = (zoneId: number) => {
  const n = [...S.motion.values()].filter(m => m.to.inside.includes(zoneId)).length;
  return n === 0 ? 'Empty' : n === 1 ? '1 vehicle inside' : `${n} vehicles inside`;
};

function drawPreview() {
  const c = S.drawing?.corners ?? [];
  src('draw')?.setData(fc([
    ...(c.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c.length > 2 ? [...c, c[0]] : c } } as GeoJSON.Feature] : []),
    ...c.map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }) as GeoJSON.Feature),
  ]));
}

async function saveZone() {
  const d = S.drawing; if (!d) return;
  const name = $<HTMLInputElement>('#zone-name').value.trim();
  if (!name) { d.error = 'Give the zone a name.'; renderZones(); $<HTMLInputElement>('#zone-name').focus(); return; }
  try {
    await source.createZone(name, d.corners);
    stopDrawing();
    setZones(await source.zones()); renderZones();
  } catch (e) { d.error = (e as Error).message; renderZones(); }
}

function stopDrawing() {
  S.drawing = null; if (map) map.getCanvas().style.cursor = ''; drawPreview(); renderZones();
}
addEventListener('keydown', e => { if (e.key === 'Escape' && S.drawing) stopDrawing(); });

/* ---------- alerts ---------- */
function renderAlerts() {
  $('#alerts').innerHTML = S.alerts.length ? S.alerts.slice(0, 100).map(a => `
    <li class="${a.type}"><i></i><span><b>${esc(a.vehicleName)}</b> ${a.type === 'enter' ? 'entered' : 'left'} <b>${esc(a.geofenceName)}</b></span><time>${clock(a.at)}</time></li>`).join('')
    : '<li class="note">No zone crossings yet. They appear here as they happen.</li>';
}

let toastTimer = 0;
function toast(a: Alert) {
  const t = $('#toast');
  t.innerHTML = `<b>${esc(a.vehicleName)}</b> ${a.type === 'enter' ? 'entered' : 'left'} <b>${esc(a.geofenceName)}</b>`;
  t.className = 'show ' + a.type;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = ''), 4000);
}

renderAll();
void boot();

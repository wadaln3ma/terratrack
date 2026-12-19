// Fetch real road routes for the trips in appsettings.json from OSRM, once, and save them
// for both the server and the browser demo. Run from the repo root: node scripts/fetch-routes.mjs
import { readFile, writeFile } from 'node:fs/promises';

const settings = JSON.parse(await readFile('src/TerraTrack.Api/appsettings.json', 'utf8'));
const { Trips, Osrm } = settings.Simulator;
const routes = [];
for (const t of Trips) {
  const url = `${Osrm}/route/v1/driving/${t.From.join(',')};${t.To.join(',')}?overview=full&geometries=geojson`;
  const res = await fetch(url, { headers: { 'user-agent': 'TerraTrack route fetch (github.com/wadaln3ma/terratrack)' } });
  const body = await res.json();
  if (body.code !== 'Ok') throw new Error(`${t.Name}: OSRM answered ${body.code}`);
  const r = body.routes[0];
  routes.push(r.geometry.coordinates.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]));
  console.log(`${t.Name}: ${(r.distance / 1000).toFixed(1)} km, ${r.geometry.coordinates.length} points`);
  await new Promise(ok => setTimeout(ok, 1100)); // the public server allows about one request a second
}
const json = JSON.stringify(routes);
await writeFile('src/TerraTrack.Api/routes.json', json);
await writeFile('web/public/routes.json', json);
console.log(`Saved ${routes.length} routes (${(json.length / 1024).toFixed(0)} KB) to src/TerraTrack.Api and web/public`);

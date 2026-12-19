using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace TerraTrack.Api.Services;

/// <summary>
/// Supplies the road routes the simulated fleet drives. In order of preference:
/// the cache from an earlier run, the routes.json shipped with the app,
/// fresh routes from an OSRM server, and finally a simple grid-like path.
/// </summary>
public sealed class RouteProvider(IHttpClientFactory http, IOptions<SimulatorOptions> options, IHostEnvironment env, ILogger<RouteProvider> log)
{
    public async Task<List<RouteWalker>> LoadAsync(CancellationToken ct)
    {
        var o = options.Value;
        var trips = o.Trips.Where(t => t.From.Length >= 2 && t.To.Length >= 2).ToList();
        var cache = Path.GetFullPath(o.RouteCache, env.ContentRootPath);
        var bundled = Path.Combine(AppContext.BaseDirectory, "routes.json");

        foreach (var file in new[] { cache, bundled })
        {
            var routes = TryRead(file, trips.Count);
            if (routes is not null)
            {
                log.LogInformation("Loaded {Count} routes from {File}", routes.Count, file);
                return routes.Select(r => new RouteWalker(r)).ToList();
            }
        }

        var result = new List<List<(double Lon, double Lat)>>();
        var allFromOsrm = true;
        var client = http.CreateClient("osrm");
        foreach (var t in trips)
        {
            var from = (t.From[0], t.From[1]);
            var to = (t.To[0], t.To[1]);
            try
            {
                var url = string.Create(CultureInfo.InvariantCulture,
                    $"{o.Osrm.TrimEnd('/')}/route/v1/driving/{from.Item1},{from.Item2};{to.Item1},{to.Item2}?overview=full&geometries=geojson");
                result.Add(ParseOsrm(await client.GetStringAsync(url, ct)));
                await Task.Delay(1100, ct); // the public OSRM server allows about one request a second
            }
            catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
            {
                log.LogWarning("No road route for {Trip} ({Message}); using a simple path", t.Name, ex.Message);
                result.Add(Fallback(from, to));
                allFromOsrm = false;
            }
        }

        if (allFromOsrm && result.Count > 0)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(cache)!);
                await File.WriteAllTextAsync(cache, Serialize(result), ct);
                log.LogInformation("Saved {Count} road routes to {File}", result.Count, cache);
            }
            catch (Exception ex) { log.LogWarning("Could not save the route cache: {Message}", ex.Message); }
        }
        return result.Select(r => new RouteWalker(r)).ToList();
    }

    /// <summary>Read the coordinates of the first route in an OSRM /route response (geometries=geojson).</summary>
    public static List<(double Lon, double Lat)> ParseOsrm(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        var code = root.GetProperty("code").GetString();
        if (code != "Ok") throw new InvalidOperationException($"OSRM answered {code}");
        var coords = root.GetProperty("routes")[0].GetProperty("geometry").GetProperty("coordinates");
        var list = new List<(double, double)>(coords.GetArrayLength());
        foreach (var c in coords.EnumerateArray()) list.Add((c[0].GetDouble(), c[1].GetDouble()));
        if (list.Count < 2) throw new InvalidOperationException("OSRM returned an empty route");
        return list;
    }

    /// <summary>East–west then north–south, like driving a street grid, in about 100 m steps.</summary>
    public static List<(double Lon, double Lat)> Fallback((double Lon, double Lat) from, (double Lon, double Lat) to)
    {
        var corner = (to.Lon, from.Lat);
        var pts = new List<(double, double)>();
        void leg((double Lon, double Lat) a, (double Lon, double Lat) b, bool last)
        {
            var n = Math.Max(1, (int)Math.Ceiling(Geo.Haversine(a, b) / 100));
            for (var i = 0; i < n + (last ? 1 : 0); i++) pts.Add((a.Lon + (b.Lon - a.Lon) * i / n, a.Lat + (b.Lat - a.Lat) * i / n));
        }
        leg(from, corner, false);
        leg(corner, to, true);
        return pts;
    }

    public static string Serialize(IEnumerable<List<(double Lon, double Lat)>> routes) =>
        JsonSerializer.Serialize(routes.Select(r => r.Select(p => new[] { Math.Round(p.Lon, 6), Math.Round(p.Lat, 6) })));

    private List<List<(double Lon, double Lat)>>? TryRead(string file, int expected)
    {
        try
        {
            if (!File.Exists(file)) return null;
            var raw = JsonSerializer.Deserialize<double[][][]>(File.ReadAllText(file));
            if (raw is null || raw.Length != expected || raw.Any(r => r.Length < 2)) return null;
            return raw.Select(r => r.Select(p => (p[0], p[1])).ToList()).ToList();
        }
        catch (Exception ex)
        {
            log.LogWarning("Ignoring {File}: {Message}", file, ex.Message);
            return null;
        }
    }
}

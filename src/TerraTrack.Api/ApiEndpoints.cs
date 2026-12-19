using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using TerraTrack.Api.Data;
using TerraTrack.Api.Hubs;
using TerraTrack.Api.Services;

namespace TerraTrack.Api;

public static class ApiEndpoints
{
    public sealed record CreateZone(string? Name, double[][]? Coordinates);

    public static void MapApi(this WebApplication app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/vehicles", (LiveState live) =>
            live.Vehicles.Select(v => new { v.Id, v.Name, v.Type, v.Color, Last = live.Latest(v.Id) }));

        api.MapGet("/geofences", async (IDbContextFactory<AppDb> dbf, CancellationToken ct) =>
        {
            await using var db = await dbf.CreateDbContextAsync(ct);
            var zones = await db.Geofences.AsNoTracking().OrderBy(g => g.Id).ToListAsync(ct);
            return zones.Select(ToDto);
        });

        api.MapPost("/geofences", async (CreateZone body, IDbContextFactory<AppDb> dbf, GeofenceMonitor monitor,
            IHubContext<TrackingHub> hub, CancellationToken ct) =>
        {
            var name = (body.Name ?? "").Trim();
            if (name.Length is 0 or > 80)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["name"] = ["Give the zone a name of up to 80 characters."] });
            if (!Geo.TryPolygon(body.Coordinates, out var polygon, out var error))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["coordinates"] = [error] });

            await using var db = await dbf.CreateDbContextAsync(ct);
            var zone = new Geofence { Name = name, Geom = polygon, CreatedAt = DateTimeOffset.UtcNow };
            db.Geofences.Add(zone);
            await db.SaveChangesAsync(ct);
            monitor.Set(zone.Id, zone.Name, zone.Geom);
            await hub.Clients.All.SendAsync("zones", ct);
            return Results.Created($"/api/geofences/{zone.Id}", ToDto(zone));
        });

        api.MapDelete("/geofences/{id:int}", async (int id, IDbContextFactory<AppDb> dbf, GeofenceMonitor monitor,
            IHubContext<TrackingHub> hub, CancellationToken ct) =>
        {
            await using var db = await dbf.CreateDbContextAsync(ct);
            var removed = await db.Geofences.Where(g => g.Id == id).ExecuteDeleteAsync(ct);
            if (removed == 0) return Results.NotFound();
            monitor.Remove(id);
            await hub.Clients.All.SendAsync("zones", ct);
            return Results.NoContent();
        });

        api.MapGet("/events", async (int? limit, IDbContextFactory<AppDb> dbf, CancellationToken ct) =>
        {
            var take = Math.Clamp(limit ?? 50, 1, 500);
            await using var db = await dbf.CreateDbContextAsync(ct);
            return await (
                from e in db.GeofenceEvents
                join v in db.Vehicles on e.VehicleId equals v.Id
                join g in db.Geofences on e.GeofenceId equals g.Id
                orderby e.OccurredAt descending, e.Id descending
                select new AlertDto(e.VehicleId, v.Name, e.GeofenceId, g.Name, e.EventType, e.OccurredAt)
            ).Take(take).ToListAsync(ct);
        });

        api.MapGet("/vehicles/{id:int}/track", async (int id, DateTimeOffset? from, DateTimeOffset? to,
            LiveState live, IDbContextFactory<AppDb> dbf, CancellationToken ct) =>
        {
            if (!live.HasVehicle(id)) return Results.NotFound();
            var t1 = (to ?? DateTimeOffset.UtcNow).ToUniversalTime();
            var t0 = (from ?? t1.AddMinutes(-15)).ToUniversalTime();
            if (t1 <= t0 || t1 - t0 > TimeSpan.FromHours(24))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["from"] = ["Choose a window of up to 24 hours that ends after it starts."] });

            await using var db = await dbf.CreateDbContextAsync(ct);
            var rows = await db.Positions.AsNoTracking()
                .Where(p => p.VehicleId == id && p.RecordedAt >= t0 && p.RecordedAt <= t1)
                .OrderBy(p => p.RecordedAt)
                .Select(p => new { p.RecordedAt, X = p.Geom.X, Y = p.Geom.Y, p.SpeedKmh })
                .Take(100_000)
                .ToListAsync(ct);

            var distance = 0.0;
            for (var i = 1; i < rows.Count; i++) distance += Geo.Haversine((rows[i - 1].X, rows[i - 1].Y), (rows[i].X, rows[i].Y));
            return Results.Ok(new
            {
                VehicleId = id,
                // [lon, lat, unix ms, km/h]: compact for long tracks
                Points = rows.Select(r => new[] { Math.Round(r.X, 6), Math.Round(r.Y, 6), r.RecordedAt.ToUnixTimeMilliseconds(), r.SpeedKmh }),
                DistanceM = Math.Round(distance, 1),
                DurationS = rows.Count > 1 ? (rows[^1].RecordedAt - rows[0].RecordedAt).TotalSeconds : 0,
                MaxSpeedKmh = rows.Count > 0 ? rows.Max(r => r.SpeedKmh) : 0,
            });
        });

        // Real devices post here. Off unless Ingest:ApiKey is set.
        api.MapPost("/positions", async ([FromHeader(Name = "X-Api-Key")] string? key, PositionInput[] batch,
            IConfiguration config, PositionPipeline pipeline, CancellationToken ct) =>
        {
            var expected = config["Ingest:ApiKey"];
            if (string.IsNullOrEmpty(expected)) return Results.NotFound();
            if (key != expected) return Results.Unauthorized();
            if (batch.Length is 0 or > 1000) return Results.BadRequest(new { error = "Send between 1 and 1000 positions." });
            return Results.Ok(await pipeline.IngestAsync(batch, ct));
        });
    }

    private static object ToDto(Geofence g) => new
    {
        g.Id,
        g.Name,
        Coordinates = g.Geom.ExteriorRing.Coordinates.Select(c => new[] { Math.Round(c.X, 7), Math.Round(c.Y, 7) }),
    };
}

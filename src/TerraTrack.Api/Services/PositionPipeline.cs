using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using NetTopologySuite.Geometries;
using TerraTrack.Api.Data;
using TerraTrack.Api.Hubs;
using Position = TerraTrack.Api.Data.Position;

namespace TerraTrack.Api.Services;

public sealed record PositionInput(int VehicleId, double Lon, double Lat, double SpeedKmh, double Heading, DateTimeOffset? RecordedAt);

public sealed record IngestResult(int Accepted, IReadOnlyList<string> Rejected);

/// <summary>
/// Every position takes the same path, simulated or from a real device:
/// validate, store in PostGIS, check zones, then broadcast to the browsers.
/// </summary>
public sealed class PositionPipeline(
    IDbContextFactory<AppDb> dbFactory,
    GeofenceMonitor zones,
    LiveState live,
    IHubContext<TrackingHub> hub,
    ILogger<PositionPipeline> log)
{
    public static string? Validate(PositionInput p, DateTimeOffset now)
    {
        if (!double.IsFinite(p.Lon) || p.Lon is < -180 or > 180) return "Longitude must be between -180 and 180.";
        if (!double.IsFinite(p.Lat) || p.Lat is < -90 or > 90) return "Latitude must be between -90 and 90.";
        if (!double.IsFinite(p.SpeedKmh) || p.SpeedKmh is < 0 or > 400) return "Speed must be between 0 and 400 km/h.";
        if (!double.IsFinite(p.Heading)) return "Heading must be a number.";
        if (p.RecordedAt is { } t && t.ToUniversalTime() > now.AddMinutes(1)) return "The timestamp is in the future.";
        return null;
    }

    public async Task<IngestResult> IngestAsync(IReadOnlyList<PositionInput> batch, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        var rejected = new List<string>();
        var accepted = new List<PositionInput>();
        foreach (var (p, i) in batch.Select((p, i) => (p, i)))
        {
            var problem = Validate(p, now) ?? (live.HasVehicle(p.VehicleId) ? null : $"Unknown vehicle {p.VehicleId}.");
            if (problem is null) accepted.Add(p);
            else rejected.Add($"#{i}: {problem}");
        }
        if (accepted.Count == 0) return new IngestResult(0, rejected);

        await using var db = await dbFactory.CreateDbContextAsync(ct);
        var updates = new List<LivePosition>(accepted.Count);
        var events = new List<GeofenceEvent>();
        foreach (var p in accepted)
        {
            var at = (p.RecordedAt ?? now).ToUniversalTime(); // Npgsql stores timestamptz only from UTC
            var heading = (p.Heading % 360 + 360) % 360;
            var point = Geo.Factory.CreatePoint(new Coordinate(p.Lon, p.Lat));
            db.Positions.Add(new Position { VehicleId = p.VehicleId, RecordedAt = at, Geom = point, SpeedKmh = p.SpeedKmh, Heading = heading });

            foreach (var (zoneId, entered) in zones.Update(p.VehicleId, point))
                events.Add(new GeofenceEvent { VehicleId = p.VehicleId, GeofenceId = zoneId, EventType = entered ? "enter" : "exit", OccurredAt = at });

            var lp = new LivePosition(p.VehicleId, p.Lon, p.Lat, p.SpeedKmh, heading, at, zones.InsideOf(p.VehicleId));
            live.Set(lp);
            updates.Add(lp);
        }
        db.GeofenceEvents.AddRange(events);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex)
        {
            // Most likely a zone deleted mid-batch. Keep the positions, drop the events.
            log.LogWarning("Saving events failed ({Message}); retrying positions only", ex.InnerException?.Message ?? ex.Message);
            foreach (var e in events) db.Entry(e).State = EntityState.Detached;
            events.Clear();
            await db.SaveChangesAsync(ct);
        }

        await hub.Clients.All.SendAsync("positions", updates, ct);
        foreach (var e in events)
            await hub.Clients.All.SendAsync("alert",
                new AlertDto(e.VehicleId, live.NameOf(e.VehicleId), e.GeofenceId, zones.NameOf(e.GeofenceId), e.EventType, e.OccurredAt), ct);
        return new IngestResult(accepted.Count, rejected);
    }
}

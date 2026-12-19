using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Options;
using TerraTrack.Api.Services;

namespace TerraTrack.Api.Data;

public static class DbSetup
{
    /// <summary>Create the schema if it is missing, seed the demo fleet and zones, and load them into memory.</summary>
    public static async Task InitialiseAsync(IServiceProvider services, CancellationToken ct = default)
    {
        var dbf = services.GetRequiredService<IDbContextFactory<AppDb>>();
        var log = services.GetRequiredService<ILoggerFactory>().CreateLogger("DbSetup");
        var options = services.GetRequiredService<IOptions<SimulatorOptions>>().Value;

        // The database container may still be starting.
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await using var db = await dbf.CreateDbContextAsync(ct);
                await db.Database.ExecuteSqlRawAsync("CREATE EXTENSION IF NOT EXISTS postgis", ct);
                // EnsureCreated() would see PostGIS's own spatial_ref_sys table and skip ours,
                // so check for one of our tables directly.
                var exists = await db.Database
                    .SqlQuery<bool>($"SELECT to_regclass('public.vehicles') IS NOT NULL AS \"Value\"")
                    .SingleAsync(ct);
                if (!exists)
                {
                    await db.GetService<IRelationalDatabaseCreator>().CreateTablesAsync(ct);
                    log.LogInformation("Created the TerraTrack schema");
                }
                break;
            }
            catch (Exception ex) when (attempt < 30 && !ct.IsCancellationRequested)
            {
                log.LogWarning("Database not ready ({Message}); retrying in 2 s", ex.Message);
                await Task.Delay(2000, ct);
            }
        }

        await using (var db = await dbf.CreateDbContextAsync(ct))
        {
            if (!await db.Vehicles.AnyAsync(ct))
            {
                db.Vehicles.AddRange(options.Vehicles.Select(v => new Vehicle { Name = v.Name, Type = v.Type, Color = v.Color, Trip = v.Trip }));
                log.LogInformation("Seeded {Count} vehicles", options.Vehicles.Count);
            }
            if (!await db.Geofences.AnyAsync(ct))
            {
                foreach (var z in options.Zones)
                {
                    var corners = Enumerable.Range(0, z.Coordinates.Length / 2)
                        .Select(i => new[] { z.Coordinates[2 * i], z.Coordinates[2 * i + 1] }).ToArray();
                    if (Geo.TryPolygon(corners, out var polygon, out var error))
                        db.Geofences.Add(new Geofence { Name = z.Name, Geom = polygon, CreatedAt = DateTimeOffset.UtcNow });
                    else
                        log.LogWarning("Skipped seed zone {Name}: {Error}", z.Name, error);
                }
            }
            await db.SaveChangesAsync(ct);

            services.GetRequiredService<LiveState>().SetVehicles(await db.Vehicles.AsNoTracking().OrderBy(v => v.Id).ToListAsync(ct));
            var monitor = services.GetRequiredService<GeofenceMonitor>();
            foreach (var g in await db.Geofences.AsNoTracking().ToListAsync(ct))
                monitor.Set(g.Id, g.Name, g.Geom);
        }
    }
}

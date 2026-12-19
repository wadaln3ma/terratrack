using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TerraTrack.Api.Data;

namespace TerraTrack.Api.Services;

/// <summary>Drives the demo fleet and sends every position through the same pipeline a real device would use.</summary>
public sealed class FleetSimulator(
    RouteProvider routes,
    PositionPipeline pipeline,
    LiveState live,
    IDbContextFactory<AppDb> dbFactory,
    IOptions<SimulatorOptions> options,
    ILogger<FleetSimulator> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var o = options.Value;
        if (!o.Enabled) { log.LogInformation("Simulator disabled"); return; }

        var walkers = await routes.LoadAsync(ct);
        if (walkers.Count == 0) { log.LogWarning("No trips configured; the simulator has nothing to drive"); return; }

        var fleet = new Fleet(walkers, live.Vehicles.Select(v => (v.Id, v.Trip)), new Random());
        var step = TimeSpan.FromSeconds(Math.Max(0.2, o.IntervalSeconds));
        var nextCleanup = DateTimeOffset.UtcNow.AddMinutes(1);
        log.LogInformation("Simulating {Vehicles} vehicles on {Routes} routes every {Step} s", live.Vehicles.Count, walkers.Count, step.TotalSeconds);

        using var timer = new PeriodicTimer(step);
        while (await timer.WaitForNextTickAsync(ct))
        {
            try
            {
                var now = DateTimeOffset.UtcNow;
                var batch = fleet.Step(step.TotalSeconds)
                    .Select(s => new PositionInput(s.VehicleId, s.Lon, s.Lat, s.SpeedKmh, s.Heading, now))
                    .ToList();
                await pipeline.IngestAsync(batch, ct);

                if (now >= nextCleanup)
                {
                    await using var db = await dbFactory.CreateDbContextAsync(ct);
                    var cutoff = now.AddHours(-Math.Max(1, o.RetentionHours));
                    var removed = await db.Positions.Where(p => p.RecordedAt < cutoff).ExecuteDeleteAsync(ct);
                    if (removed > 0) log.LogInformation("Removed {Count} positions older than {Hours} h", removed, o.RetentionHours);
                    nextCleanup = now.AddMinutes(10);
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception ex) { log.LogError(ex, "Simulator step failed"); }
        }
    }
}

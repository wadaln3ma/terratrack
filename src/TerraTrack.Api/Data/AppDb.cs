using Microsoft.EntityFrameworkCore;

namespace TerraTrack.Api.Data;

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<Vehicle> Vehicles => Set<Vehicle>();
    public DbSet<Position> Positions => Set<Position>();
    public DbSet<Geofence> Geofences => Set<Geofence>();
    public DbSet<GeofenceEvent> GeofenceEvents => Set<GeofenceEvent>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.HasPostgresExtension("postgis");

        b.Entity<Vehicle>(e =>
        {
            e.ToTable("vehicles");
            e.Property(x => x.Name).HasMaxLength(60);
            e.Property(x => x.Type).HasMaxLength(20);
            e.Property(x => x.Color).HasMaxLength(9);
        });

        b.Entity<Position>(e =>
        {
            e.ToTable("positions");
            e.Property(x => x.Geom).HasColumnType("geometry(Point,4326)");
            e.HasIndex(x => x.Geom).HasMethod("gist");
            // History queries are always "one vehicle, a time range".
            e.HasIndex(x => new { x.VehicleId, x.RecordedAt });
            e.HasOne<Vehicle>().WithMany().HasForeignKey(x => x.VehicleId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<Geofence>(e =>
        {
            e.ToTable("geofences");
            e.Property(x => x.Name).HasMaxLength(80);
            e.Property(x => x.Geom).HasColumnType("geometry(Polygon,4326)");
            e.HasIndex(x => x.Geom).HasMethod("gist");
        });

        b.Entity<GeofenceEvent>(e =>
        {
            e.ToTable("geofence_events");
            e.Property(x => x.EventType).HasMaxLength(5);
            e.HasIndex(x => x.OccurredAt);
            e.HasOne<Vehicle>().WithMany().HasForeignKey(x => x.VehicleId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Geofence>().WithMany().HasForeignKey(x => x.GeofenceId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}

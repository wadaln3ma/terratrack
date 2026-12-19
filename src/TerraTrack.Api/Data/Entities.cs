using NetTopologySuite.Geometries;

namespace TerraTrack.Api.Data;

public class Vehicle
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string Color { get; set; } = "";
    /// <summary>Which simulated trip the vehicle drives.</summary>
    public int Trip { get; set; }
}

/// <summary>One GPS fix.</summary>
public class Position
{
    public long Id { get; set; }
    public int VehicleId { get; set; }
    public DateTimeOffset RecordedAt { get; set; }
    public Point Geom { get; set; } = null!;
    public double SpeedKmh { get; set; }
    public double Heading { get; set; }
}

public class Geofence
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public Polygon Geom { get; set; } = null!;
    public DateTimeOffset CreatedAt { get; set; }
}

public class GeofenceEvent
{
    public long Id { get; set; }
    public int VehicleId { get; set; }
    public int GeofenceId { get; set; }
    /// <summary>"enter" or "exit".</summary>
    public string EventType { get; set; } = "";
    public DateTimeOffset OccurredAt { get; set; }
}

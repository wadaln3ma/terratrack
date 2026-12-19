namespace TerraTrack.Api;

public sealed class SimulatorOptions
{
    public bool Enabled { get; set; } = true;
    public double IntervalSeconds { get; set; } = 1;
    public int RetentionHours { get; set; } = 24;
    public string RouteCache { get; set; } = "data/routes.json";
    public string Osrm { get; set; } = "https://router.project-osrm.org";
    public List<VehicleSeed> Vehicles { get; set; } = [];
    public List<TripSeed> Trips { get; set; } = [];
    public List<ZoneSeed> Zones { get; set; } = [];
}

public sealed class VehicleSeed
{
    public string Name { get; set; } = "";
    public string Type { get; set; } = "van";
    public string Color { get; set; } = "#e8401c";
    public int Trip { get; set; }
}

public sealed class TripSeed
{
    public string Name { get; set; } = "";
    public double[] From { get; set; } = [];
    public double[] To { get; set; } = [];
}

/// <summary>A zone as a flat list of corners: lon, lat, lon, lat, …</summary>
public sealed class ZoneSeed
{
    public string Name { get; set; } = "";
    public double[] Coordinates { get; set; } = [];
}

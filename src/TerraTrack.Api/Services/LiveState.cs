using System.Collections.Concurrent;
using TerraTrack.Api.Data;

namespace TerraTrack.Api.Services;

public sealed record LivePosition(int VehicleId, double Lon, double Lat, double SpeedKmh, double Heading, DateTimeOffset RecordedAt, int[] Inside);

public sealed record AlertDto(int VehicleId, string VehicleName, int GeofenceId, string GeofenceName, string Type, DateTimeOffset At);

/// <summary>The fleet register and each vehicle's latest position, kept in memory for instant reads.</summary>
public sealed class LiveState
{
    private readonly ConcurrentDictionary<int, LivePosition> _latest = new();
    private volatile Vehicle[] _vehicles = [];

    public IReadOnlyList<Vehicle> Vehicles => _vehicles;
    public void SetVehicles(IEnumerable<Vehicle> vehicles) => _vehicles = vehicles.ToArray();
    public bool HasVehicle(int id) => Array.Exists(_vehicles, v => v.Id == id);
    public string NameOf(int id) => Array.Find(_vehicles, v => v.Id == id)?.Name ?? $"Vehicle {id}";

    public LivePosition? Latest(int vehicleId) => _latest.TryGetValue(vehicleId, out var p) ? p : null;
    public void Set(LivePosition p) => _latest[p.VehicleId] = p;
}

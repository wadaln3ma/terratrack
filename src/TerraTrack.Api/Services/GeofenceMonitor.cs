using NetTopologySuite.Geometries;
using NetTopologySuite.Geometries.Prepared;

namespace TerraTrack.Api.Services;

/// <summary>
/// Remembers which zones each vehicle is inside and reports crossings.
/// Zones are held as prepared geometries, so each check is fast.
/// </summary>
public sealed class GeofenceMonitor
{
    private readonly object _gate = new();
    private readonly Dictionary<int, (string Name, IPreparedGeometry Shape)> _zones = new();
    private readonly Dictionary<int, HashSet<int>> _inside = new();
    private readonly Dictionary<int, Point> _last = new();

    /// <summary>Add or replace a zone. Vehicles already inside a new zone count as inside, with no event.</summary>
    public void Set(int zoneId, string name, Geometry shape)
    {
        lock (_gate)
        {
            var prepared = PreparedGeometryFactory.Prepare(shape);
            _zones[zoneId] = (name, prepared);
            foreach (var (vehicleId, point) in _last)
            {
                if (prepared.Contains(point)) _inside[vehicleId].Add(zoneId);
                else _inside[vehicleId].Remove(zoneId);
            }
        }
    }

    public void Remove(int zoneId)
    {
        lock (_gate)
        {
            _zones.Remove(zoneId);
            foreach (var set in _inside.Values) set.Remove(zoneId);
        }
    }

    public string NameOf(int zoneId)
    {
        lock (_gate) return _zones.TryGetValue(zoneId, out var z) ? z.Name : $"Zone {zoneId}";
    }

    /// <summary>
    /// Record a new position and return the zones entered or left since the last one.
    /// The first position of a vehicle sets its state without raising events, since nothing
    /// is known about where it was before.
    /// </summary>
    public List<(int ZoneId, bool Entered)> Update(int vehicleId, Point position)
    {
        lock (_gate)
        {
            var now = _zones.Where(z => z.Value.Shape.Contains(position)).Select(z => z.Key).ToHashSet();
            _last[vehicleId] = position;
            if (!_inside.TryGetValue(vehicleId, out var before))
            {
                _inside[vehicleId] = now;
                return [];
            }
            var changes = now.Except(before).Select(id => (id, true))
                .Concat(before.Except(now).Select(id => (id, false)))
                .ToList();
            _inside[vehicleId] = now;
            return changes;
        }
    }

    public int[] InsideOf(int vehicleId)
    {
        lock (_gate) return _inside.TryGetValue(vehicleId, out var s) ? s.Order().ToArray() : [];
    }
}

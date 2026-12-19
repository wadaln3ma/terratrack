namespace TerraTrack.Api.Services;

public sealed record VehicleState(int VehicleId, double Lon, double Lat, double SpeedKmh, double Heading);

/// <summary>
/// Drives vehicles back and forth along their routes with believable city behaviour:
/// they accelerate gently, brake harder, change cruising speed now and then, and stop at lights.
/// </summary>
public sealed class Fleet
{
    private sealed class Car
    {
        public int Id;
        public RouteWalker Route = null!;
        public double At, Speed, Target, StopFor;
        public int Dir = 1;
    }

    private readonly List<Car> _cars = [];
    private readonly Random _rng;

    public Fleet(IReadOnlyList<RouteWalker> routes, IEnumerable<(int Id, int Trip)> vehicles, Random rng)
    {
        if (routes.Count == 0) throw new ArgumentException("No routes to drive.", nameof(routes));
        _rng = rng;
        foreach (var (id, trip) in vehicles)
        {
            var route = routes[((trip % routes.Count) + routes.Count) % routes.Count];
            _cars.Add(new Car
            {
                Id = id,
                Route = route,
                At = rng.NextDouble() * route.Length,
                Dir = rng.Next(2) == 0 ? 1 : -1,
                Target = 40 + rng.NextDouble() * 50,
            });
        }
    }

    public List<VehicleState> Step(double seconds)
    {
        var states = new List<VehicleState>(_cars.Count);
        foreach (var c in _cars)
        {
            if (c.StopFor > 0)
            {
                c.StopFor -= seconds;
                c.Speed = Math.Max(0, c.Speed - 25 * seconds);
            }
            else
            {
                if (_rng.NextDouble() < 0.008 * seconds) c.StopFor = 15 + _rng.NextDouble() * 45;
                if (_rng.NextDouble() < 0.02 * seconds) c.Target = 40 + _rng.NextDouble() * 50;
                c.Speed += Math.Clamp(c.Target - c.Speed, -20 * seconds, 8 * seconds);
            }

            c.At += c.Dir * c.Speed / 3.6 * seconds;
            if (c.At >= c.Route.Length) { c.At = c.Route.Length; c.Dir = -1; }
            else if (c.At <= 0) { c.At = 0; c.Dir = 1; }

            var (lon, lat, heading) = c.Route.At(c.At);
            if (c.Dir < 0) heading = (heading + 180) % 360;
            states.Add(new VehicleState(c.Id, lon, lat, Math.Round(c.Speed, 1), Math.Round(heading, 1)));
        }
        return states;
    }
}

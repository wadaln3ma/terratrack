namespace TerraTrack.Api.Services;

/// <summary>A polyline that can be walked by distance: where am I, and which way am I facing, after d metres?</summary>
public sealed class RouteWalker
{
    private readonly double[] _lon, _lat, _cum;

    public RouteWalker(IEnumerable<(double Lon, double Lat)> points)
    {
        var pts = new List<(double Lon, double Lat)>();
        foreach (var p in points)
            if (pts.Count == 0 || Geo.Haversine(pts[^1], p) > 0.01) pts.Add(p);
        if (pts.Count < 2) throw new ArgumentException("A route needs at least two distinct points.", nameof(points));

        _lon = pts.Select(p => p.Lon).ToArray();
        _lat = pts.Select(p => p.Lat).ToArray();
        _cum = new double[pts.Count];
        for (var i = 1; i < pts.Count; i++) _cum[i] = _cum[i - 1] + Geo.Haversine(pts[i - 1], pts[i]);
    }

    /// <summary>Length in metres.</summary>
    public double Length => _cum[^1];

    public IEnumerable<(double Lon, double Lat)> Points => _lon.Select((x, i) => (x, _lat[i]));

    public (double Lon, double Lat, double Heading) At(double distance)
    {
        var d = Math.Clamp(distance, 0, Length);
        var i = Array.BinarySearch(_cum, d);
        if (i < 0) i = ~i - 1;
        i = Math.Clamp(i, 0, _cum.Length - 2);
        var seg = _cum[i + 1] - _cum[i];
        var f = seg > 0 ? (d - _cum[i]) / seg : 0;
        return (
            _lon[i] + (_lon[i + 1] - _lon[i]) * f,
            _lat[i] + (_lat[i + 1] - _lat[i]) * f,
            Geo.Bearing((_lon[i], _lat[i]), (_lon[i + 1], _lat[i + 1])));
    }
}

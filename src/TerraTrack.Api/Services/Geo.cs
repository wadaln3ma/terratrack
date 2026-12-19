using NetTopologySuite.Algorithm;
using NetTopologySuite.Geometries;

namespace TerraTrack.Api.Services;

/// <summary>Geometry helpers. Coordinates are WGS 84 longitude/latitude (SRID 4326).</summary>
public static class Geo
{
    public const double EarthRadius = 6371008.8; // mean radius, metres

    public static readonly GeometryFactory Factory = new(new PrecisionModel(), 4326);

    public static double Haversine((double Lon, double Lat) a, (double Lon, double Lat) b)
    {
        double rad(double d) => d * Math.PI / 180;
        var dLat = rad(b.Lat - a.Lat);
        var dLon = rad(b.Lon - a.Lon);
        var h = Math.Pow(Math.Sin(dLat / 2), 2) + Math.Cos(rad(a.Lat)) * Math.Cos(rad(b.Lat)) * Math.Pow(Math.Sin(dLon / 2), 2);
        return 2 * EarthRadius * Math.Asin(Math.Min(1, Math.Sqrt(h)));
    }

    /// <summary>Initial bearing from a to b, degrees clockwise from north, 0 ≤ b &lt; 360.</summary>
    public static double Bearing((double Lon, double Lat) a, (double Lon, double Lat) b)
    {
        double rad(double d) => d * Math.PI / 180;
        var y = Math.Sin(rad(b.Lon - a.Lon)) * Math.Cos(rad(b.Lat));
        var x = Math.Cos(rad(a.Lat)) * Math.Sin(rad(b.Lat)) - Math.Sin(rad(a.Lat)) * Math.Cos(rad(b.Lat)) * Math.Cos(rad(b.Lon - a.Lon));
        return (Math.Atan2(y, x) * 180 / Math.PI + 360) % 360;
    }

    /// <summary>Build a valid zone polygon from corners in order, rejecting anything unusable.</summary>
    public static bool TryPolygon(double[][]? corners, out Polygon polygon, out string error)
    {
        polygon = null!;
        error = "";
        if (corners is null || corners.Length < 3)
        {
            error = "A zone needs at least three corners.";
            return false;
        }

        var ring = new List<Coordinate>();
        foreach (var c in corners)
        {
            if (c is null || c.Length < 2 || !double.IsFinite(c[0]) || !double.IsFinite(c[1])
                || c[0] is < -180 or > 180 || c[1] is < -90 or > 90)
            {
                error = "Every corner needs a longitude between -180 and 180 and a latitude between -90 and 90.";
                return false;
            }
            var p = new Coordinate(c[0], c[1]);
            if (ring.Count == 0 || !ring[^1].Equals2D(p)) ring.Add(p);
        }
        if (ring.Count > 1 && ring[0].Equals2D(ring[^1])) ring.RemoveAt(ring.Count - 1);
        if (ring.Count < 3)
        {
            error = "A zone needs at least three different corners.";
            return false;
        }
        ring.Add(ring[0].Copy());

        var poly = Factory.CreatePolygon(ring.ToArray());
        if (!poly.IsValid || poly.Area <= 0)
        {
            error = "The zone's edges cross each other. Place the corners in order around the edge.";
            return false;
        }
        // GeoJSON wants the outer ring anticlockwise.
        if (!Orientation.IsCCW(poly.Shell.CoordinateSequence)) poly = (Polygon)poly.Reverse();
        poly.SRID = 4326;
        polygon = poly;
        return true;
    }
}

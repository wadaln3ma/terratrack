using TerraTrack.Api.Services;

namespace TerraTrack.Tests;

public class GeoTests
{
    // Reference values computed independently (Python, same mean Earth radius).
    [Fact]
    public void Haversine_matches_reference()
    {
        Assert.Equal(845101.919, Geo.Haversine((46.6753, 24.7136), (39.1925, 21.4858)), 2);
        Assert.Equal(111195.080, Geo.Haversine((0, 0), (1, 0)), 2);
    }

    [Theory]
    [InlineData(0, 0, 0, 1, 0)]
    [InlineData(0, 0, 1, 0, 90)]
    [InlineData(0, 0, 0, -1, 180)]
    [InlineData(0, 0, -1, 0, 270)]
    [InlineData(46.6753, 24.7136, 39.1925, 21.4858, 246.3796)]
    public void Bearing_is_clockwise_from_north(double lon1, double lat1, double lon2, double lat2, double expected)
    {
        Assert.Equal(expected, Geo.Bearing((lon1, lat1), (lon2, lat2)), 3);
    }

    [Fact]
    public void Polygon_is_closed_and_anticlockwise()
    {
        double[][] clockwise = [[0, 0], [0, 1], [1, 1], [1, 0]];
        Assert.True(Geo.TryPolygon(clockwise, out var p, out _));
        Assert.Equal(5, p.ExteriorRing.NumPoints);
        Assert.Equal(4326, p.SRID);
        Assert.True(NetTopologySuite.Algorithm.Orientation.IsCCW(p.Shell.CoordinateSequence));
    }

    [Fact]
    public void Polygon_rejects_bad_input()
    {
        Assert.False(Geo.TryPolygon(null, out _, out _));
        Assert.False(Geo.TryPolygon([[0, 0], [1, 1]], out _, out var tooFew));
        Assert.Contains("three", tooFew);
        Assert.False(Geo.TryPolygon([[0, 0], [1, 1], [1, 0], [0, 1]], out _, out var bowtie));
        Assert.Contains("cross", bowtie);
        Assert.False(Geo.TryPolygon([[0, 0], [200, 1], [1, 0]], out _, out _));
        Assert.False(Geo.TryPolygon([[0, 0], [0, 0], [0, 0], [0, 0]], out _, out _));
    }
}

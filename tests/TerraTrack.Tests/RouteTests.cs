using TerraTrack.Api.Services;

namespace TerraTrack.Tests;

public class RouteTests
{
    private static readonly RouteWalker East = new([(0, 0), (1, 0)]);

    [Fact]
    public void Length_is_the_sum_of_segments()
    {
        var w = new RouteWalker([(0, 0), (1, 0), (1, 1)]);
        Assert.Equal(Geo.Haversine((0, 0), (1, 0)) + Geo.Haversine((1, 0), (1, 1)), w.Length, 6);
    }

    [Fact]
    public void Walks_by_distance_and_faces_along_the_road()
    {
        var (lon, lat, heading) = East.At(East.Length / 2);
        Assert.Equal(0.5, lon, 9);
        Assert.Equal(0, lat, 9);
        Assert.Equal(90, heading, 6);
    }

    [Fact]
    public void Clamps_to_the_ends()
    {
        Assert.Equal(0, East.At(-50).Lon, 12);
        Assert.Equal(1, East.At(East.Length + 50).Lon, 12);
    }

    [Fact]
    public void Ignores_repeated_points()
    {
        var w = new RouteWalker([(0, 0), (0, 0), (1, 0), (1, 0)]);
        Assert.Equal(East.Length, w.Length, 6);
        Assert.Throws<ArgumentException>(() => new RouteWalker([(5, 5), (5, 5)]));
    }

    [Fact]
    public void Parses_an_osrm_response()
    {
        const string json = """
            {"code":"Ok","routes":[{"geometry":{"coordinates":[[46.6744,24.7114],[46.6701,24.7189],[46.64,24.7629]],"type":"LineString"},
             "distance":7012.3,"duration":601.2}],"waypoints":[]}
            """;
        var pts = RouteProvider.ParseOsrm(json);
        Assert.Equal(3, pts.Count);
        Assert.Equal((46.6701, 24.7189), pts[1]);
        Assert.Throws<InvalidOperationException>(() => RouteProvider.ParseOsrm("""{"code":"NoRoute","routes":[]}"""));
    }

    [Fact]
    public void Fallback_goes_from_start_to_end_in_short_steps()
    {
        var pts = RouteProvider.Fallback((46.67, 24.71), (46.64, 24.76));
        Assert.Equal((46.67, 24.71), pts[0]);
        Assert.Equal(46.64, pts[^1].Lon, 9);
        Assert.Equal(24.76, pts[^1].Lat, 9);
        for (var i = 1; i < pts.Count; i++) Assert.True(Geo.Haversine(pts[i - 1], pts[i]) < 120);
    }

    [Fact]
    public void Fleet_stays_on_its_route_at_city_speeds()
    {
        var route = new RouteWalker(RouteProvider.Fallback((46.67, 24.71), (46.64, 24.76)));
        var fleet = new Fleet([route], [(1, 0), (2, 0), (3, 7)], new Random(42));
        for (var t = 0; t < 3600; t++)
        {
            foreach (var s in fleet.Step(1))
            {
                Assert.InRange(s.SpeedKmh, 0, 95);
                Assert.InRange(s.Heading, 0, 360);
                Assert.InRange(s.Lon, 46.64 - 1e-9, 46.67 + 1e-9);
                Assert.InRange(s.Lat, 24.71 - 1e-9, 24.76 + 1e-9);
            }
        }
    }
}

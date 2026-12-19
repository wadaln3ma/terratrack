using NetTopologySuite.Geometries;
using TerraTrack.Api.Services;

namespace TerraTrack.Tests;

public class ZoneTests
{
    private static Point At(double lon, double lat) => Geo.Factory.CreatePoint(new Coordinate(lon, lat));

    private static GeofenceMonitor WithSquare()
    {
        Assert.True(Geo.TryPolygon([[0, 0], [1, 0], [1, 1], [0, 1]], out var square, out _));
        var m = new GeofenceMonitor();
        m.Set(7, "Depot", square);
        return m;
    }

    [Fact]
    public void First_fix_sets_state_without_an_event()
    {
        var m = WithSquare();
        Assert.Empty(m.Update(1, At(0.5, 0.5)));
        Assert.Equal(new[] { 7 }, m.InsideOf(1));
    }

    [Fact]
    public void Reports_enter_then_exit_once_each()
    {
        var m = WithSquare();
        m.Update(1, At(-1, 0.5));
        Assert.Equal(new[] { (7, true) }, m.Update(1, At(0.5, 0.5)));
        Assert.Empty(m.Update(1, At(0.6, 0.5)));
        Assert.Equal(new[] { (7, false) }, m.Update(1, At(2, 0.5)));
        Assert.Empty(m.InsideOf(1));
    }

    [Fact]
    public void A_new_zone_around_a_vehicle_raises_no_event()
    {
        var m = new GeofenceMonitor();
        m.Update(1, At(0.5, 0.5));
        Assert.True(Geo.TryPolygon([[0, 0], [1, 0], [1, 1], [0, 1]], out var square, out _));
        m.Set(3, "New", square);
        Assert.Equal(new[] { 3 }, m.InsideOf(1));
        Assert.Empty(m.Update(1, At(0.4, 0.4)));
    }

    [Fact]
    public void Removing_a_zone_forgets_it()
    {
        var m = WithSquare();
        m.Update(1, At(0.5, 0.5));
        m.Remove(7);
        Assert.Empty(m.InsideOf(1));
        Assert.Empty(m.Update(1, At(2, 2)));
    }

    [Fact]
    public void Validates_positions()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Null(PositionPipeline.Validate(new PositionInput(1, 46.7, 24.7, 50, 90, now), now));
        Assert.NotNull(PositionPipeline.Validate(new PositionInput(1, 190, 24.7, 50, 90, now), now));
        Assert.NotNull(PositionPipeline.Validate(new PositionInput(1, 46.7, double.NaN, 50, 90, now), now));
        Assert.NotNull(PositionPipeline.Validate(new PositionInput(1, 46.7, 24.7, -3, 90, now), now));
        Assert.NotNull(PositionPipeline.Validate(new PositionInput(1, 46.7, 24.7, 50, 90, now.AddHours(1)), now));
        Assert.Null(PositionPipeline.Validate(new PositionInput(1, 46.7, 24.7, 50, 90, null), now));
    }
}

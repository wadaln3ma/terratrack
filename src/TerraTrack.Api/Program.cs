using Microsoft.EntityFrameworkCore;
using TerraTrack.Api;
using TerraTrack.Api.Data;
using TerraTrack.Api.Hubs;
using TerraTrack.Api.Services;

var builder = WebApplication.CreateBuilder(args);

var connection = builder.Configuration.GetConnectionString("Db")
    ?? throw new InvalidOperationException("Set ConnectionStrings:Db");
builder.Services.AddDbContextFactory<AppDb>(o => o.UseNpgsql(connection, npgsql => npgsql.UseNetTopologySuite()));

builder.Services.Configure<SimulatorOptions>(builder.Configuration.GetSection("Simulator"));
builder.Services.AddHttpClient("osrm", c =>
{
    c.Timeout = TimeSpan.FromSeconds(20);
    c.DefaultRequestHeaders.UserAgent.ParseAdd("TerraTrack/1.0 (+https://github.com/wadaln3ma/terratrack)");
});
builder.Services.AddSingleton<GeofenceMonitor>();
builder.Services.AddSingleton<LiveState>();
builder.Services.AddSingleton<PositionPipeline>();
builder.Services.AddSingleton<RouteProvider>();
builder.Services.AddHostedService<FleetSimulator>();
builder.Services.AddSignalR();
builder.Services.AddProblemDetails();

var app = builder.Build();

await DbSetup.InitialiseAsync(app.Services, app.Lifetime.ApplicationStopping);

app.UseExceptionHandler();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapHub<TrackingHub>("/hubs/tracking");
app.MapApi();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapFallbackToFile("index.html");

app.Run();

/// <summary>Visible to integration tests.</summary>
public partial class Program
{
}

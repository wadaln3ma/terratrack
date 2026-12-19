using Microsoft.AspNetCore.SignalR;

namespace TerraTrack.Api.Hubs;

/// <summary>
/// The server pushes to browsers: "positions" (a batch of LivePosition), "alert" (AlertDto)
/// and "zones" (the zone list changed). Clients don't call the hub.
/// </summary>
public sealed class TrackingHub : Hub
{
}

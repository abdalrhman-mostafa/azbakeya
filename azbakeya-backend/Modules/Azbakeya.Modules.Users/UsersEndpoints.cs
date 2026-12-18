using System.Security.Claims;
using Azbakeya.Application.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Azbakeya.Modules.Users;

public sealed record ProfileUpdateRequest(string? FullName, string? WhatsappNumber, string? FacebookUrl, short? DistrictId);

public static class UsersEndpoints
{
    private static Dictionary<string, string[]> Problem(string field, string message) =>
        new() { [field] = new[] { message } };

    public static IEndpointRouteBuilder MapUsersEndpoints(this IEndpointRouteBuilder app)
    {
        var users = app.MapGroup("/api/users").WithTags("Users");

        users.MapPatch("/me", async (ProfileUpdateRequest request, HttpContext http, IUserRepository repo, ILocationRepository locations, CancellationToken ct) =>
        {
            var idClaim = http.User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (idClaim is null || !Guid.TryParse(idClaim, out var userId)) return Results.Unauthorized();

            if (string.IsNullOrWhiteSpace(request.FullName) || request.FullName.Trim().Length < 2)
                return Results.ValidationProblem(Problem("fullName", "Enter your full name."));

            if (request.DistrictId is { } districtId && !await locations.DistrictExistsAsync(districtId, ct))
                return Results.ValidationProblem(Problem("districtId", "Unknown district."));

            await repo.UpdateProfileAsync(userId, request.FullName.Trim(), request.WhatsappNumber, request.FacebookUrl, request.DistrictId, ct);
            return Results.NoContent();
        }).RequireAuthorization().WithName("UpdateProfile");

        var locations = app.MapGroup("/api/locations").WithTags("Locations");

        locations.MapGet("/governorates", async (ILocationRepository repo, CancellationToken ct) =>
        {
            var items = await repo.GetGovernoratesAsync(ct);
            return Results.Ok(new { items });
        }).WithName("Governorates");

        locations.MapGet("/districts", async (ILocationRepository repo, CancellationToken ct) =>
        {
            return Results.Ok(new { items = await repo.GetAllDistrictsAsync(ct) });
        }).WithName("ListAllDistricts");

        locations.MapGet("/governorates/{governorateId:int}/districts", async (int governorateId, ILocationRepository repo, CancellationToken ct) =>
        {
            var items = await repo.GetDistrictsAsync((short)governorateId, ct);
            return Results.Ok(new { items });
        }).WithName("Districts");

        return app;
    }
}

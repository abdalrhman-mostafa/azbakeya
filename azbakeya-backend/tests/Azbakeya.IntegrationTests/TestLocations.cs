using System.Net.Http.Json;
using System.Text.Json;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// A district that really exists, together with the governorate it belongs to.
///
/// District ids come from the migrations, so a test cannot assume "1" is a district: 003 replaces
/// the starter rows from 002 and every id in that list is gone. A listing's district and
/// governorate are tied together by a composite foreign key, so a guessed pair is rejected by the
/// database; the tests read a real pair from the API instead.
/// </summary>
internal static class TestLocations
{
    public static async Task<(int GovernorateId, int DistrictId)> FirstAsync(HttpClient client)
    {
        var body = await client.GetFromJsonAsync<JsonElement>("/api/locations/districts");
        var district = body.GetProperty("items").EnumerateArray().First();

        return (
            district.GetProperty("governorateId").GetInt32(),
            district.GetProperty("id").GetInt32());
    }
}

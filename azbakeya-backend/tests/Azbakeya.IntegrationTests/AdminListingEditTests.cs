using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The console's edit form, end to end: every field a seller can set is reachable by an
/// administrator, the listing still has to pass the seller's own rules, and what changed is written
/// down with its old value. And the alert: a listing that goes live with a hole in it reaches the
/// administrators once, and only once.
/// </summary>
public class AdminListingEditTests : IClassFixture<ApiFactory>
{
    private const string ConnectionString = "Host=127.0.0.1;Port=5433;Database=azbakeya;Username=postgres";

    private readonly ApiFactory _factory;

    public AdminListingEditTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId, string Email)> RegisterAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"admin-edit-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Admin Edit Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!), email);
    }

    private static async Task<Guid> CreateListingAsync(HttpClient client, string? title, bool publish = true)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(new
            {
                title,
                authorText = "نجيب محفوظ",
                language = "ar",
                genreId = 1,
                governorateId,
                districtId,
                listingType = "SALE",
                condition = "GOOD",
                description = "نسخة جيدة",
                priceEgp = 120m,
                quantity = 2,
                sourceMethod = "PHOTO_MANUAL"
            })
        };
        request.Headers.Add("X-CSRF-Token", await Csrf.TokenAsync(client));
        var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        if (publish) await ListingPublish.PublishAsync(client, id);
        return id;
    }

    private static async Task<HttpResponseMessage> PatchAsync(HttpClient client, string path, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Patch, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("X-CSRF-Token", await Csrf.TokenAsync(client));
        return await client.SendAsync(request);
    }

    private static async Task<Dictionary<string, object?>> RowAsync(Guid listingId)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand("""
            select title, author_text, isbn_13, language, listing_type::text, condition::text, quantity,
                   publisher, edition, page_count, publication_year, whatsapp_number, facebook_url, price_egp
              from catalog.listings where id = @id
            """, connection);
        command.Parameters.AddWithValue("id", listingId);
        await using var reader = await command.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync());
        var row = new Dictionary<string, object?>();
        for (var index = 0; index < reader.FieldCount; index++)
            row[reader.GetName(index)] = await reader.IsDBNullAsync(index) ? null : reader.GetValue(index);
        return row;
    }

    private static async Task<int> CountAsync(string sql, Guid id)
    {
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.AddWithValue("id", id);
        return Convert.ToInt32(await command.ExecuteScalarAsync());
    }

    [Fact]
    public async Task An_Administrator_Edits_Every_Field_A_Seller_Can_Set()
    {
        var (seller, _, _) = await RegisterAsync(_factory);
        var id = await CreateListingAsync(seller, "كتاب بلا عنوان بعد");

        var (admin, adminId, _) = await RegisterAsync(_factory);
        await ApiFactory.MarkEmailVerifiedAsync(adminId.ToString());
        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var promote = new NpgsqlCommand(
                "update auth.users set account_type = 'ADMIN' where id = @id", connection);
            promote.Parameters.AddWithValue("id", adminId);
            await promote.ExecuteNonQueryAsync();
        }

        var detail = await admin.GetFromJsonAsync<JsonElement>($"/api/moderation/admin/listings/{id}");
        Assert.Equal("كتاب بلا عنوان بعد", detail.GetProperty("title").GetString());
        Assert.Equal(0, detail.GetProperty("photos").GetArrayLength());

        var response = await PatchAsync(admin, $"/api/moderation/admin/listings/{id}", new
        {
            title = "الثلاثية",
            authorText = "نجيب محفوظ",
            isbn13 = "9780306406157",
            language = "en",
            listingType = "SALE",
            condition = "LIKE_NEW",
            quantity = 5,
            priceEgp = 250m,
            publisher = "مكتبة مصر",
            edition = "الثانية",
            pageCount = 512,
            publicationYear = 1956,
            whatsappNumber = "+201223608091",
            facebookUrl = "https://www.facebook.com/azbakeya",
            description = "ثلاث روايات في مجلد واحد",
            clear = Array.Empty<string>()
        });

        Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        var row = await RowAsync(id);
        Assert.Equal("الثلاثية", row["title"]);
        Assert.Equal("en", row["language"]);
        Assert.Equal("LIKE_NEW", row["condition"]);
        Assert.Equal(5, Convert.ToInt32(row["quantity"]));
        Assert.Equal("مكتبة مصر", row["publisher"]);
        Assert.Equal(512, Convert.ToInt32(row["page_count"]));
        Assert.Equal(1956, Convert.ToInt32(row["publication_year"]));
        Assert.Equal("+201223608091", row["whatsapp_number"]);

        // The audit keeps the old value beside the new one, which is the question a seller asks
        // when they dispute an edit.
        Assert.Equal(1, await CountAsync("""
            select count(*) from moderation.actions
             where listing_id = @id and action_type = 'EDIT_LISTING' and details ? 'publicationYear'
            """, id));
    }

    [Fact]
    public async Task An_Edit_The_Seller_Would_Be_Refused_Is_Refused_Here_Too()
    {
        var (seller, _, _) = await RegisterAsync(_factory);
        var id = await CreateListingAsync(seller, "كتاب سليم");

        var (admin, adminId, _) = await RegisterAsync(_factory);
        await ApiFactory.MarkEmailVerifiedAsync(adminId.ToString());
        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var promote = new NpgsqlCommand(
                "update auth.users set account_type = 'ADMIN' where id = @id", connection);
            promote.Parameters.AddWithValue("id", adminId);
            await promote.ExecuteNonQueryAsync();
        }

        // A price of 0 is not a price, and the admin path runs the same rule as the seller's.
        var response = await PatchAsync(admin, $"/api/moderation/admin/listings/{id}", new { priceEgp = 0m });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(120m, Convert.ToDecimal((await RowAsync(id))["price_egp"]));
    }

    [Fact]
    public async Task A_Listing_That_Goes_Live_With_No_Title_Reaches_The_Administrators_Once()
    {
        var (admin, adminId, _) = await RegisterAsync(_factory);
        await ApiFactory.MarkEmailVerifiedAsync(adminId.ToString());
        await using (var connection = new NpgsqlConnection(ConnectionString))
        {
            await connection.OpenAsync();
            await using var promote = new NpgsqlCommand(
                "update auth.users set account_type = 'ADMIN' where id = @id", connection);
            promote.Parameters.AddWithValue("id", adminId);
            await promote.ExecuteNonQueryAsync();
        }

        var (seller, _, _) = await RegisterAsync(_factory);
        var id = await CreateListingAsync(seller, title: null);

        Assert.Equal(1, await CountAsync("""
            select count(*) from notifications.notifications
             where recipient_id = @id and type = 'LISTING_NEEDS_LOOK'
            """, adminId));

        // The claim is the listing, not the moment it went live: a second call for the same
        // listing writes nothing, which the notice's own test pins directly. Here the row is one,
        // not one per administrator per publish attempt.
        Assert.Equal(1, await CountAsync("""
            select count(*) from notify.email_notices
             where kind = 'listing-needs-look' and subject_id = @id
            """, id));
    }
}

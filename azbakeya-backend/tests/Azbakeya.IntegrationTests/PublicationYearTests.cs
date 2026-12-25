using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Xunit;

namespace Azbakeya.IntegrationTests;

/// <summary>
/// The year a listing's edition was printed (migration 030). It is nullable, it is never invented, and
/// it arrives from a source that already knows it rather than from a seller's memory.
/// </summary>
public class PublicationYearTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _factory;

    public PublicationYearTests(ApiFactory factory) => _factory = factory;

    private static async Task<(HttpClient Client, Guid UserId)> SignedInAsync(ApiFactory factory)
    {
        var client = factory.CreateClient();
        var email = $"year-{Guid.NewGuid():N}@example.com";
        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            fullName = "Publication Year Tester",
            email,
            password = "Passw0rd1",
            accountType = "INDIVIDUAL",
            acceptedTerms = true
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        await ApiFactory.MarkEmailVerifiedAsync(email);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (client, Guid.Parse(body.GetProperty("user").GetProperty("id").GetString()!));
    }

    private static async Task<string> CsrfAsync(HttpClient client)
    {
        var body = await (await client.GetAsync("/api/auth/csrf")).Content.ReadFromJsonAsync<JsonElement>();
        return body.GetProperty("csrfToken").GetString()!;
    }

    private static async Task<HttpResponseMessage> PostListingAsync(HttpClient client, object body)
    {
        var token = await CsrfAsync(client);
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/listings")
        {
            Content = JsonContent.Create(body)
        };
        request.Headers.Add("X-CSRF-Token", token);
        return await client.SendAsync(request);
    }

    /// <summary>Everything a listing needs and nothing it does not: no year unless one is passed in.</summary>
    private static async Task<object> ListingBodyAsync(HttpClient client, short? year, Guid? editionId = null)
    {
        var (governorateId, districtId) = await TestLocations.FirstAsync(client);
        return new
        {
            title = $"كتاب سنة النشر {Guid.NewGuid():N}",
            authorText = "نجيب محفوظ",
            language = "ar",
            genreId = 1,
            governorateId,
            districtId,
            listingType = "SALE",
            condition = "GOOD",
            description = "نسخة جيدة",
            priceEgp = 120m,
            quantity = 1,
            sourceMethod = "PHOTO_MANUAL",
            publicationYear = year,
            bookEditionId = editionId
        };
    }

    private static async Task<short?> YearOfAsync(HttpClient client, Guid id)
    {
        var body = await client.GetFromJsonAsync<JsonElement>($"/api/listings/{id}");
        var year = body.GetProperty("listing").GetProperty("publicationYear");
        return year.ValueKind == JsonValueKind.Null ? null : year.GetInt16();
    }

    [Fact]
    public async Task A_year_typed_by_the_seller_is_stored_and_read_back()
    {
        var (client, _) = await SignedInAsync(_factory);
        var response = await PostListingAsync(client, await ListingBodyAsync(client, 2019));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        Assert.Equal(2019, body.GetProperty("listing").GetProperty("publicationYear").GetInt16());
        Assert.Equal((short)2019, await YearOfAsync(client, id));
    }

    [Fact]
    public async Task A_listing_with_no_year_has_no_year_and_is_not_given_one()
    {
        var (client, _) = await SignedInAsync(_factory);
        var response = await PostListingAsync(client, await ListingBodyAsync(client, null));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        Assert.Equal(JsonValueKind.Null, body.GetProperty("listing").GetProperty("publicationYear").ValueKind);
        Assert.Null(await YearOfAsync(client, id));
    }

    [Fact]
    public async Task An_old_year_is_kept_and_a_future_one_within_the_range_is_kept()
    {
        var (client, _) = await SignedInAsync(_factory);

        var old = await PostListingAsync(client, await ListingBodyAsync(client, 1890));
        Assert.Equal(HttpStatusCode.Created, old.StatusCode);
        var oldBody = await old.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1890, oldBody.GetProperty("listing").GetProperty("publicationYear").GetInt16());

        var next = (short)(DateTime.UtcNow.Year + 1);
        var upcoming = await PostListingAsync(client, await ListingBodyAsync(client, next));
        Assert.Equal(HttpStatusCode.Created, upcoming.StatusCode);
        var upcomingBody = await upcoming.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(next, upcomingBody.GetProperty("listing").GetProperty("publicationYear").GetInt16());
    }

    [Theory]
    [InlineData(1499)]
    [InlineData(1200)]
    [InlineData(2200)]
    public async Task A_year_outside_the_range_is_refused_with_a_field_message(short year)
    {
        var (client, _) = await SignedInAsync(_factory);
        var response = await PostListingAsync(client, await ListingBodyAsync(client, year));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(body.GetProperty("errors").TryGetProperty("publicationYear", out _));
    }

    [Fact]
    public async Task An_edit_sets_the_year_and_a_later_edit_without_it_leaves_it_alone()
    {
        var (client, _) = await SignedInAsync(_factory);
        var created = await PostListingAsync(client, await ListingBodyAsync(client, null));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var createdBody = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(createdBody.GetProperty("listing").GetProperty("id").GetString()!);
        Assert.Null(await YearOfAsync(client, id));

        var token = await CsrfAsync(client);
        var set = new HttpRequestMessage(HttpMethod.Patch, $"/api/listings/{id}")
        {
            Content = JsonContent.Create(new { publicationYear = 2005 })
        };
        set.Headers.Add("X-CSRF-Token", token);
        var setResponse = await client.SendAsync(set);
        Assert.Equal(HttpStatusCode.OK, setResponse.StatusCode);
        Assert.Equal((short)2005, await YearOfAsync(client, id));

        // A patch that says nothing about the year is not a patch that clears it.
        var titleToken = await CsrfAsync(client);
        var rename = new HttpRequestMessage(HttpMethod.Patch, $"/api/listings/{id}")
        {
            Content = JsonContent.Create(new { title = "عنوان آخر" })
        };
        rename.Headers.Add("X-CSRF-Token", titleToken);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(rename)).StatusCode);
        Assert.Equal((short)2005, await YearOfAsync(client, id));
    }

    [Fact]
    public async Task A_listing_attached_to_an_edition_inherits_its_year()
    {
        var (client, _) = await SignedInAsync(_factory);

        var token = await CsrfAsync(client);
        var bookRequest = new HttpRequestMessage(HttpMethod.Post, "/api/catalog/books")
        {
            Content = JsonContent.Create(new
            {
                titleAr = $"كتاب مرجعي {Guid.NewGuid():N}",
                genreId = 1,
                isbn13 = ValidIsbn13(),
                publisher = "دار المعارف",
                language = "ar",
                publicationYear = 1998
            })
        };
        bookRequest.Headers.Add("X-CSRF-Token", token);
        var book = await client.SendAsync(bookRequest);
        Assert.Equal(HttpStatusCode.Created, book.StatusCode);
        var bookBody = await book.Content.ReadFromJsonAsync<JsonElement>();
        var editionId = Guid.Parse(bookBody.GetProperty("editionId").GetString()!);

        // The seller does not type the year: the edition already knows it.
        var response = await PostListingAsync(client, await ListingBodyAsync(client, null, editionId));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        Assert.Equal((short)1998, await YearOfAsync(client, id));
    }

    [Fact]
    public async Task A_year_the_seller_types_wins_over_the_edition_it_points_at()
    {
        var (client, _) = await SignedInAsync(_factory);

        var token = await CsrfAsync(client);
        var bookRequest = new HttpRequestMessage(HttpMethod.Post, "/api/catalog/books")
        {
            Content = JsonContent.Create(new
            {
                titleAr = $"كتاب مرجعي {Guid.NewGuid():N}",
                genreId = 1,
                isbn13 = ValidIsbn13(),
                publisher = "دار المعارف",
                language = "ar",
                publicationYear = 1970
            })
        };
        bookRequest.Headers.Add("X-CSRF-Token", token);
        var book = await client.SendAsync(bookRequest);
        Assert.Equal(HttpStatusCode.Created, book.StatusCode);
        var bookBody = await book.Content.ReadFromJsonAsync<JsonElement>();
        var editionId = Guid.Parse(bookBody.GetProperty("editionId").GetString()!);

        var response = await PostListingAsync(client, await ListingBodyAsync(client, 1971, editionId));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        var id = Guid.Parse(body.GetProperty("listing").GetProperty("id").GetString()!);
        Assert.Equal((short)1971, await YearOfAsync(client, id));
    }

    /// <summary>
    /// What the migration's backfill promises: after it runs, no listing that points at an edition
    /// with a known year is left without one. Checked against the database itself, because the
    /// backfill is SQL and the API can only see what it wrote.
    /// </summary>
    [Fact]
    public async Task The_backfill_gives_a_listing_its_editions_year()
    {
        var (client, userId) = await SignedInAsync(_factory);
        await using var connection = new NpgsqlConnection(ApiFactory.ConnectionString);
        await connection.OpenAsync();

        // A listing that predates the column: it points at an edition that knows its year, and it
        // carries none of its own.
        await using var seed = new NpgsqlCommand("""
            with master as (
                insert into catalog.master_books (title_normalized, genre_id)
                values ('كتاب بلا سنة ' || gen_random_uuid(), 1)
                returning id
            ), edition as (
                insert into catalog.book_editions (master_book_id, publisher, language, publication_year, source)
                select id, 'دار المعارف', 'ar', 1966, 'USER' from master
                returning id
            )
            insert into catalog.listings
                (seller_id, seller_type, title, language, genre_id, governorate_id, district_id,
                 listing_type, condition, price_egp, quantity, source_method, status, book_edition_id)
            select @sellerId, 'INDIVIDUAL', 'كتاب بلا سنة', 'ar', 1, d.governorate_id, d.id,
                   'SALE', 'GOOD', 50, 1, 'PHOTO_MANUAL', 'DRAFT', edition.id
              from edition
              join lateral (select id, governorate_id from auth.districts order by id limit 1) d on true
            returning id
            """, connection);
        seed.Parameters.AddWithValue("sellerId", userId);
        var listingId = (Guid)(await seed.ExecuteScalarAsync())!;

        // The statement the migration runs, on the row it has to fix.
        await using var backfill = new NpgsqlCommand("""
            update catalog.listings l
               set publication_year = e.publication_year
              from catalog.book_editions e
             where e.id = l.book_edition_id
               and l.publication_year is null
               and e.publication_year is not null
               and l.id = @id
            """, connection);
        backfill.Parameters.AddWithValue("id", listingId);
        Assert.Equal(1, await backfill.ExecuteNonQueryAsync());

        await using var read = new NpgsqlCommand(
            "select publication_year from catalog.listings where id = @id", connection);
        read.Parameters.AddWithValue("id", listingId);
        Assert.Equal((short)1966, (short)(await read.ExecuteScalarAsync())!);
    }

    /// <summary>
    /// The invariant the migration leaves behind, checked against the database itself: no listing
    /// that points at an edition with a known year is missing its own.
    /// </summary>
    [Fact]
    public async Task No_listing_whose_edition_has_a_year_is_left_without_one()
    {
        await using var connection = new NpgsqlConnection(ApiFactory.ConnectionString);
        await connection.OpenAsync();

        await using var check = new NpgsqlCommand("""
            select count(*)
              from catalog.listings l
              join catalog.book_editions e on e.id = l.book_edition_id
             where e.publication_year is not null
               and l.publication_year is null
            """, connection);
        Assert.Equal(0L, (long)(await check.ExecuteScalarAsync())!);
    }

    /// <summary>A valid ISBN-13 with a fresh body, so a run never collides with an edition already stored.</summary>
    private static string ValidIsbn13()
    {
        var digits = new List<int> { 9, 7, 8 };
        var random = new Random();
        for (var i = 0; i < 9; i += 1) digits.Add(random.Next(0, 10));
        var sum = 0;
        for (var i = 0; i < 12; i += 1) sum += digits[i] * (i % 2 == 0 ? 1 : 3);
        var check = (10 - (sum % 10)) % 10;
        digits.Add(check);
        return string.Concat(digits);
    }
}

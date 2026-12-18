using Azbakeya.Application.Abstractions;
using Dapper;

namespace Azbakeya.Infrastructure.Database;

public sealed class LocationRepository : ILocationRepository
{
    private readonly IDbConnectionFactory _factory;

    public LocationRepository(IDbConnectionFactory factory) => _factory = factory;

    public async Task<IReadOnlyList<Governorate>> GetGovernoratesAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<Governorate>(
            "select id as Id, name_en as NameEn, name_ar as NameAr from auth.governorates order by id");
        return rows.ToList();
    }

    public async Task<IReadOnlyList<District>> GetDistrictsAsync(short governorateId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<District>("""
            select id as Id, governorate_id as GovernorateId, name_en as NameEn, name_ar as NameAr
              from auth.districts where governorate_id = @governorateId order by name_en
            """, new { governorateId });
        return rows.ToList();
    }

    public async Task<bool> DistrictExistsAsync(short districtId, CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        return await db.ExecuteScalarAsync<bool>(
            "select exists(select 1 from auth.districts where id = @districtId)", new { districtId });
    }

    public async Task<IReadOnlyList<District>> GetAllDistrictsAsync(CancellationToken ct)
    {
        using var db = await _factory.OpenAsync(ct);
        var rows = await db.QueryAsync<District>("""
            select id as Id, governorate_id as GovernorateId, name_en as NameEn, name_ar as NameAr
              from auth.districts order by governorate_id, id
            """);
        return rows.ToList();
    }
}

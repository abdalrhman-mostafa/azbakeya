namespace Azbakeya.Application.Abstractions;

public sealed record Governorate(short Id, string NameEn, string NameAr);
public sealed record District(short Id, short GovernorateId, string NameEn, string NameAr);

public interface ILocationRepository
{
    Task<IReadOnlyList<Governorate>> GetGovernoratesAsync(CancellationToken ct);
    Task<IReadOnlyList<District>> GetDistrictsAsync(short governorateId, CancellationToken ct);
    Task<IReadOnlyList<District>> GetAllDistrictsAsync(CancellationToken ct);
    Task<bool> DistrictExistsAsync(short districtId, CancellationToken ct);
}

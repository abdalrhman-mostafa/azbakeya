namespace Azbakeya.Application.Abstractions;

public sealed record NewProposal(
    Guid ConversationId, Guid? ParentProposalId, Guid ProposerId, Guid ReceiverId,
    Guid TargetListingId, decimal CashDifferenceEgp, DateTimeOffset? ExpiresAt);

public sealed record ProposalRecord(
    Guid Id, Guid ConversationId, Guid? ParentProposalId, Guid ProposerId, Guid ReceiverId,
    Guid TargetListingId, decimal CashDifferenceEgp, string Status, DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt, DateTimeOffset? ExpiresAt, DateTimeOffset? CompletedAt);

public sealed record OfferedItem(Guid ProposalId, Guid OfferedListingId, bool IsAccepted);

public enum AcceptOutcome
{
    Accepted,
    NotFound,
    NotReceiver,
    NotPending,
    Expired,
    TargetUnavailable,
    OfferedUnavailable,
    AlreadyCommitted,
    ListingNotOwned
}

public interface IExchangeRepository
{
    Task<ProposalRecord> CreateAsync(NewProposal proposal, IReadOnlyList<Guid> offeredListingIds, CancellationToken ct);
    Task<ProposalRecord?> GetAsync(Guid id, CancellationToken ct);
    Task<IReadOnlyList<OfferedItem>> GetItemsAsync(Guid proposalId, CancellationToken ct);
    Task<IReadOnlyList<ProposalRecord>> ListForUserAsync(Guid userId, int limit, CancellationToken ct);
    Task<(AcceptOutcome Outcome, ProposalRecord? Proposal)> AcceptAsync(
        Guid proposalId, Guid receiverId, DateTimeOffset now, CancellationToken ct);
    Task<(bool Changed, string? Error, ProposalRecord? Proposal)> TransitionAsync(
        Guid proposalId, Guid userId, string action, DateTimeOffset now, CancellationToken ct);
    Task<int> ExpireStaleAsync(DateTimeOffset now, CancellationToken ct);
}

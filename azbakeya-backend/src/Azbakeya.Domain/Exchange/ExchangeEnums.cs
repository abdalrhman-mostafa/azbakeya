namespace Azbakeya.Domain.Exchange;

public enum ProposalStatus { PENDING, ACCEPTED, DECLINED, COUNTERED, COMPLETED, CANCELLED, EXPIRED }

public static class ProposalTransitions
{
    public static bool CanDecline(ProposalStatus status) => status == ProposalStatus.PENDING;
    public static bool CanCancel(ProposalStatus status) => status == ProposalStatus.PENDING;
    public static bool CanCounter(ProposalStatus status) => status == ProposalStatus.PENDING;
    public static bool CanComplete(ProposalStatus status) => status == ProposalStatus.ACCEPTED;
}

using Xunit;

// Every test in this project talks to one database, so they take turns. Two of them writing the
// same table at the same moment is what made the outbox test fail on a run where nothing was wrong,
// and a gate that a rerun can turn green is not a gate.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

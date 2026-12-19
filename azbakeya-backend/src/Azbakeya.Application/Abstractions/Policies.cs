namespace Azbakeya.Application.Abstractions;

/// <summary>
/// The names of the authorization policies the API host registers, so a module endpoint asks for one
/// by name without referencing the host. A policy that does not exist fails at startup when an
/// endpoint is built, which is the loud failure wanted here rather than a route that silently lets
/// everyone through.
/// </summary>
public static class Policies
{
    /// <summary>
    /// Signed in, and the account's email address has been confirmed. Browsing stays open to anyone;
    /// this guards the actions that put something into the marketplace or into another person's inbox.
    /// </summary>
    public const string VerifiedEmail = "VerifiedEmail";

    /// <summary>An account whose type is ADMIN. Registered in Program.cs.</summary>
    public const string Admin = "Admin";
}

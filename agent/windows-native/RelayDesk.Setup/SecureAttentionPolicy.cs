namespace RelayDesk.Setup;

// The same decision is used before the local confirmation and immediately
// before the write. Unrecognised values are treated as an administrator policy.
internal enum AttentionPolicyState { Missing, ServicesAllowed, Restricted }
internal enum AttentionSetupAction { AlreadyAllowed, OfferLocalEnable, ReferToAdministrator }

internal static class SecureAttentionPolicy
{
    public static AttentionPolicyState State(object? value) => value switch
    {
        null => AttentionPolicyState.Missing,
        int number when number is 1 or 3 => AttentionPolicyState.ServicesAllowed,
        _ => AttentionPolicyState.Restricted,
    };

    public static AttentionSetupAction Action(AttentionPolicyState policy, bool administrator, bool standalone)
        => policy == AttentionPolicyState.ServicesAllowed ? AttentionSetupAction.AlreadyAllowed
            : policy == AttentionPolicyState.Missing && administrator && standalone ? AttentionSetupAction.OfferLocalEnable
            : AttentionSetupAction.ReferToAdministrator;

    public static bool CanApply(bool approved, AttentionPolicyState policy, bool administrator, bool standalone)
        => approved && Action(policy, administrator, standalone) == AttentionSetupAction.OfferLocalEnable;
}

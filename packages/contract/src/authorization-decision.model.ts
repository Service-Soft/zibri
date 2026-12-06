/**
 * Where the consent page sends the person once they decided, as the authorization server answers a consent or a
 * refusal.
 */
export type AuthorizationDecisionModel = {
    /**
     * The redirect uri of the client, with the code or the refusal in its query.
     */
    redirectUrl: string
};

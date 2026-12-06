/**
 * What a person grants a client at the consent page, as `POST /authorization-requests/:authorizationRequestId/consent`
 * of the authorization server takes it.
 */
export type AuthorizationConsentModel = {
    /**
     * The service account the client acts as.
     */
    serviceAccountId: string,
    /**
     * The tenant the client acts in, one the service account is a member of.
     */
    tenantId: string,
    /**
     * The permissions the client may use, at least one, each one a role of the service account carries in the tenant.
     */
    permissions: string[]
};

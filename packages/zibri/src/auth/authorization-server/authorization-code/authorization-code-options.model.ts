/**
 * What the authorization code grant of the authorization server allows (RFC 6749, 4.1): the clients a person may
 * grant a service account to, and where the person consents.
 */
export type AuthorizationCodeOptions = {
    /**
     * The clients that may ask for a grant, by the https urls of their client ID metadata documents, which are their
     * `client_id`s, such as `https://claude.ai/oauth/mcp-oauth-client-metadata`. Any other client is refused.
     */
    allowedClientIdMetadataUrls: string[],
    /**
     * The page of the application's frontend where a person logs in and consents, by its absolute url. The
     * authorization endpoint sends the person there with the `authorizationRequestId` in the query, or with `error`
     * and `error_description` for a request it refuses before the client's redirect uri is known.
     */
    consentPageUrl: string,
    /**
     * How long a refresh token lasts. Every refresh hands out a new one that lasts as long, so a grant ends once its
     * client has not refreshed for this long, and when its api key is revoked.
     */
    refreshTokenExpiresInMs: number,
    /**
     * How long a person has to consent once the client sent them. Ten minutes by default.
     */
    authorizationRequestExpiresInMs?: number,
    /**
     * How long the client has to exchange an authorization code for a token. One minute by default.
     */
    codeExpiresInMs?: number
};
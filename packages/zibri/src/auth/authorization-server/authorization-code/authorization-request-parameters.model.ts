/**
 * What a client sends a person to the authorization endpoint with (RFC 6749, 4.1.1, RFC 7636, 4.3, RFC 8707, 2), each
 * left out as the client left it out, so that what is missing is answered the way OAuth2 says.
 */
export type AuthorizationRequestParameters = {
    /**
     * What the client asks for: `code`.
     */
    responseType: string | undefined,
    /**
     * The client, by the url of its client ID metadata document.
     */
    clientId: string | undefined,
    /**
     * Where the client wants the answer, one of the redirect uris of its metadata document.
     */
    redirectUri: string | undefined,
    /**
     * What the client wants handed back with the answer.
     */
    state: string | undefined,
    /**
     * The permissions the client asks for, separated by spaces.
     */
    scope: string | undefined,
    /**
     * The challenge of the client's PKCE verifier.
     */
    codeChallenge: string | undefined,
    /**
     * How the challenge was made from the verifier: `S256`.
     */
    codeChallengeMethod: string | undefined,
    /**
     * Who the tokens are for.
     */
    resource: string | undefined
};
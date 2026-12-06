import { type ApiKey } from '../../strategies/api-key/api-key.model';
import { type AuthorizationServerEndpoint } from '../authorization-server-endpoint.model';
import { type TokenRequest } from '../token-request.model';
import { type AuthorizationConsent } from './authorization-consent.model';
import { type AuthorizationDecision } from './authorization-decision.model';
import { type AuthorizationRequestParameters } from './authorization-request-parameters.model';
import { type PendingAuthorizationRequest } from './pending-authorization-request.model';

/**
 * What the token endpoint issues an access token for: the api key a person granted a client, and the refresh token
 * the client gets next.
 */
export type RedeemedAuthorizationGrant = {
    /**
     * The api key the person granted.
     */
    apiKey: ApiKey,
    /**
     * Who the tokens are for, empty for the application.
     */
    resource: string[],
    /**
     * The refresh token the client is handed beside the access token.
     */
    refreshToken: string
};

/**
 * Interface for the service of the authorization code grant (RFC 6749, 4.1): the requests at the authorization
 * endpoint, a person's decision on them, and the codes and refresh tokens a client exchanges.
 */
export interface AuthorizationCodeServiceInterface {
    /**
     * Takes a request at the authorization endpoint, and answers where the person is sent: the consent page with the
     * request, the consent page with the error when the client or its redirect uri cannot be trusted, or the client
     * with the error otherwise.
     */
    startAuthorization: (endpoint: AuthorizationServerEndpoint, parameters: AuthorizationRequestParameters) => Promise<string>,
    /**
     * Finds a request a person has not decided on yet. Throws a NotFoundError when there is none, or it expired.
     */
    findPendingRequest: (id: string) => Promise<PendingAuthorizationRequest>,
    /**
     * Grants the client of a request an api key of a service account, and answers where the person is sent: back to
     * the client with the code. Throws a NotFoundError like `findPendingRequest`, and a BadRequestError when the key
     * cannot be created.
     */
    consent: (endpoint: AuthorizationServerEndpoint, id: string, consent: AuthorizationConsent) => Promise<AuthorizationDecision>,
    /**
     * Refuses the client of a request, and answers where the person is sent: back to the client with `access_denied`.
     * Throws a NotFoundError like `findPendingRequest`.
     */
    deny: (endpoint: AuthorizationServerEndpoint, id: string) => Promise<AuthorizationDecision>,
    /**
     * Exchanges an authorization code, once. Throws an OAuth2Error `invalid_grant` when the code, the PKCE verifier,
     * the client or the redirect uri does not match.
     */
    redeemCode: (endpoint: AuthorizationServerEndpoint, request: TokenRequest) => Promise<RedeemedAuthorizationGrant>,
    /**
     * Exchanges a refresh token for the next one. A refresh token used before revokes the grant. Throws an
     * OAuth2Error `invalid_grant` when the token is not valid, expired or used, or the client does not match.
     */
    redeemRefreshToken: (endpoint: AuthorizationServerEndpoint, request: TokenRequest) => Promise<RedeemedAuthorizationGrant>
}
import { createHash, randomBytes } from 'node:crypto';

import { type Repository } from '../../../data-source/repository/repository';
import { type RepositoryTransaction } from '../../../data-source/transaction/repository-transaction.type';
import { SpanningTransaction } from '../../../data-source/transaction/spanning-transaction.model';
import { TransactionUtilities } from '../../../data-source/transaction/transaction.utilities';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { Injectable } from '../../../di/decorators/injectable.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { BadRequestError } from '../../../error-handling/errors/bad-request.error';
import { NotFoundError } from '../../../error-handling/errors/not-found.error';
import { KnownHeader } from '../../../http/known-header.enum';
import { MimeType } from '../../../http/mime-type.enum';
import { type TranslatedString } from '../../../localization/models/translated-string.model';
import { $ts } from '../../../localization/translate.function';
import { UUIDUtilities } from '../../../utilities/uuid.utilities';
import { type AuthServiceInterface } from '../../auth-service.interface';
import { type HashServiceInterface } from '../../hash/hash-service.interface';
import { Sha256HashStrategy } from '../../hash/strategies/sha256.hash-strategy';
import { type BaseUser } from '../../models/base-user.model';
import { type Permission } from '../../roles/permission.type';
import { type RoleServiceInterface } from '../../roles/role-service.interface';
import { ServiceAccountUtilities } from '../../service-account/service-account.utilities';
import { ApiKeyAuthenticationMethod } from '../../strategies/api-key/api-key-authentication-method.enum';
import { type ApiKeyServiceInterface } from '../../strategies/api-key/api-key-service.interface';
import { ApiKey, type ApiKeyCreateDto } from '../../strategies/api-key/api-key.model';
import { type AuthorizationServerEndpoint } from '../authorization-server-endpoint.model';
import { OAuth2ErrorCode } from '../oauth2-error-code.enum';
import { OAuth2Error } from '../oauth2.error';
import { type TokenRequest } from '../token-request.model';
import { type AuthorizationCodeOptions } from './authorization-code-options.model';
import { type AuthorizationCodeServiceInterface, type RedeemedAuthorizationGrant } from './authorization-code-service.interface';
import { type AuthorizationConsent } from './authorization-consent.model';
import { type AuthorizationDecision } from './authorization-decision.model';
import { type AuthorizationRequestParameters } from './authorization-request-parameters.model';
import { OAuth2AuthorizationRequest,
    type OAuth2AuthorizationRequestConsentData,
    type OAuth2AuthorizationRequestCreateData } from './oauth2-authorization-request.model';
import { OAuth2RefreshToken, type OAuth2RefreshTokenCreateData } from './oauth2-refresh-token.model';
import { type PendingAuthorizationRequest } from './pending-authorization-request.model';

/**
 * What a PKCE challenge made by S256 looks like: a SHA-256 hash, base64url encoded without padding (RFC 7636, 4.2).
 */
const S256_CHALLENGE: RegExp = /^[\w-]{43}$/;

/**
 * What a PKCE verifier looks like (RFC 7636, 4.1).
 */
const CODE_VERIFIER: RegExp = /^[\w.~-]{43,128}$/;

/**
 * What a client's metadata document says about it, as far as the authorization server reads it.
 */
type ClientMetadata = {
    /**
     * The name it gives itself, if any.
     */
    clientName: string | undefined,
    /**
     * Where it may be sent answers.
     */
    redirectUris: string[]
};

/**
 * Where a client is sent an answer of the authorization endpoint.
 */
type ClientRedirect = {
    /**
     * The redirect uri of the client.
     */
    redirectUri: string,
    /**
     * The state the client sent with the request, handed back with the answer, if it sent one.
     */
    state: string | undefined
};

/**
 * A request at the authorization endpoint that is refused, and where the person is sent with the refusal.
 */
type RefusedAuthorization = {
    /**
     * What went wrong.
     */
    error: OAuth2ErrorCode,
    /**
     * Why.
     */
    description: TranslatedString,
    /**
     * The redirect uri of the client once it is known to be one of the client's, and the state to hand back with it.
     * Undefined before, when the person is sent to the consent page instead.
     */
    client: ClientRedirect | undefined
};

/**
 * Default implementation of the service of the authorization code grant.
 */
@Injectable({ register: 'onUse' })
export class AuthorizationCodeService implements AuthorizationCodeServiceInterface {
    // read when used rather than injected, so that an application without the grant never resolves them
    private get requestRepository(): Repository<
        OAuth2AuthorizationRequest,
        OAuth2AuthorizationRequestCreateData,
        OAuth2AuthorizationRequestConsentData
    > {
        return inject(repositoryTokenFor(OAuth2AuthorizationRequest));
    }

    private get refreshTokenRepository(): Repository<OAuth2RefreshToken, OAuth2RefreshTokenCreateData> {
        return inject(repositoryTokenFor(OAuth2RefreshToken));
    }

    private get apiKeyRepository(): Repository<ApiKey, ApiKeyCreateDto> {
        return inject(repositoryTokenFor(ApiKey));
    }

    private get apiKeyService(): ApiKeyServiceInterface {
        return inject(ZIBRI_DI_TOKENS.API_KEY_SERVICE);
    }

    private get authService(): AuthServiceInterface {
        return inject(ZIBRI_DI_TOKENS.AUTH_SERVICE);
    }

    private get hashService(): HashServiceInterface {
        return inject(ZIBRI_DI_TOKENS.HASH_SERVICE);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async startAuthorization(endpoint: AuthorizationServerEndpoint, parameters: AuthorizationRequestParameters): Promise<string> {
        const options: Required<AuthorizationCodeOptions> = this.getOptions(endpoint);
        try {
            const clientId: string = this.validateClientId(options, parameters.clientId);
            const metadata: ClientMetadata = await this.resolveClientMetadata(clientId);
            const redirectUri: string = this.validateRedirectUri(metadata, parameters.redirectUri);
            const client: RefusedAuthorization['client'] = { redirectUri, state: parameters.state };
            const request: OAuth2AuthorizationRequest = await this.requestRepository.create({
                clientId,
                clientName: metadata.clientName ?? new URL(clientId).host,
                redirectUri,
                state: parameters.state,
                codeChallenge: this.validateChallenge(parameters, client),
                scope: parameters.scope?.split(' ').filter(permission => permission !== '') ?? [],
                resource: this.validateResource(endpoint, parameters.resource, client),
                expiresAt: new Date(Date.now() + options.authorizationRequestExpiresInMs)
            });
            const consentPage: URL = new URL(options.consentPageUrl);
            consentPage.searchParams.set('authorizationRequestId', request.id);
            return consentPage.toString();
        }
        catch (error) {
            if (!(error instanceof AuthorizationRefusalError)) {
                throw error;
            }
            const refused: RefusedAuthorization = error.refused;
            // a redirect uri not known to be the client's is never sent anything, so that the endpoint sends nobody to
            // a site of somebody else's choosing (RFC 6749, 4.1.2.1)
            return refused.client == undefined
                ? this.toUrl(options.consentPageUrl, { error: refused.error, error_description: refused.description })
                : this.toClientUrl(endpoint, refused.client, { error: refused.error, error_description: refused.description });
        }
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async findPendingRequest(id: string): Promise<PendingAuthorizationRequest> {
        const request: OAuth2AuthorizationRequest = await this.resolvePendingRequest(id, undefined);
        return {
            id: request.id,
            clientId: request.clientId,
            clientName: request.clientName,
            redirectHost: new URL(request.redirectUri).host,
            scope: request.scope,
            expiresAt: request.expiresAt
        };
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async consent(endpoint: AuthorizationServerEndpoint, id: string, consent: AuthorizationConsent): Promise<AuthorizationDecision> {
        const options: Required<AuthorizationCodeOptions> = this.getOptions(endpoint);
        const permissions: Permission[] = this.validatePermissions(consent.permissions);
        const code: string = randomBytes(32).toString('base64url');
        const request: OAuth2AuthorizationRequest = await TransactionUtilities.runAndCommit(
            new SpanningTransaction(),
            async transaction => {
                const pending: OAuth2AuthorizationRequest = await this.resolvePendingRequest(id, transaction);
                const account: BaseUser<string> = await ServiceAccountUtilities.resolveServiceAccount(
                    consent.serviceAccountId,
                    transaction
                );
                const apiKey: ApiKey = await this.authService.createApiKey(
                    account.id,
                    {
                        name: pending.clientName,
                        permissions,
                        tenantId: consent.tenantId,
                        // the grant ends once its client stops refreshing, see redeemRefreshToken
                        expiresAt: new Date(Date.now() + options.refreshTokenExpiresInMs),
                        clientAuthentication: { method: ApiKeyAuthenticationMethod.NONE },
                        requireDpop: false
                    },
                    transaction
                );
                // by a filter rather than by id, so that a second decision on the same request in the meantime is refused
                // rather than handing out a second code
                const updated: number = await this.requestRepository.updateAll(
                    { id: pending.id, apiKeyId: null },
                    { code, apiKeyId: apiKey.id, expiresAt: new Date(Date.now() + options.codeExpiresInMs) },
                    { transaction }
                );
                if (updated !== 1) {
                    throw new NotFoundError($ts`The authorization request does not exist or has expired.`);
                }
                return pending;
            }
        );
        return {
            redirectUrl: this.toClientUrl(endpoint, { redirectUri: request.redirectUri, state: request.state ?? undefined }, { code })
        };
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async deny(endpoint: AuthorizationServerEndpoint, id: string): Promise<AuthorizationDecision> {
        const request: OAuth2AuthorizationRequest = await this.resolvePendingRequest(id, undefined);
        await this.requestRepository.deleteAll({ id: request.id, apiKeyId: null });
        return {
            redirectUrl: this.toClientUrl(
                endpoint,
                { redirectUri: request.redirectUri, state: request.state ?? undefined },
                { error: OAuth2ErrorCode.ACCESS_DENIED, error_description: $ts`The client was refused access.` }
            )
        };
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async redeemCode(endpoint: AuthorizationServerEndpoint, request: TokenRequest): Promise<RedeemedAuthorizationGrant> {
        const options: Required<AuthorizationCodeOptions> = this.getOptions(endpoint);
        if (
            request.code == undefined
            || request.code_verifier == undefined
            || request.redirect_uri == undefined
            || request.client_id == undefined
        ) {
            throw new OAuth2Error(
                OAuth2ErrorCode.INVALID_REQUEST,
                $ts`The authorization_code grant needs a code, a code_verifier, a redirect_uri and a client_id.`
            );
        }
        const refused: OAuth2Error = new OAuth2Error(
            OAuth2ErrorCode.INVALID_GRANT,
            $ts`The authorization code is not valid, has expired or was used.`
        );
        const authorization: OAuth2AuthorizationRequest | undefined = await this.requestRepository.findOne({
            where: { code: await this.hashService.hash(request.code, { strategy: Sha256HashStrategy }) },
            required: false
        });
        // deleted before anything else is checked, so that a code is exchanged once whatever the outcome (RFC 6749,
        // 4.1.2), and the one of two exchanges at once that deletes it is the one that goes on
        const taken: number = authorization == undefined ? 0 : await this.requestRepository.deleteAll({ id: authorization.id });
        if (
            authorization?.apiKeyId == undefined
            || taken !== 1
            || new Date(authorization.expiresAt).getTime() <= Date.now()
            || authorization.clientId !== request.client_id
            || authorization.redirectUri !== request.redirect_uri
            || !CODE_VERIFIER.test(request.code_verifier)
            || createHash('sha256').update(request.code_verifier)
                .digest('base64url') !== authorization.codeChallenge
        ) {
            throw refused;
        }
        const apiKey: ApiKey | undefined = await this.apiKeyService.findActiveById(authorization.apiKeyId);
        if (apiKey == undefined) {
            throw refused;
        }
        const resource: string[] = this.validateTokenResource(authorization.resource, request.resource);
        return {
            apiKey,
            resource,
            refreshToken: await this.createRefreshToken(options, apiKey, authorization.clientId, resource)
        };
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async redeemRefreshToken(endpoint: AuthorizationServerEndpoint, request: TokenRequest): Promise<RedeemedAuthorizationGrant> {
        const options: Required<AuthorizationCodeOptions> = this.getOptions(endpoint);
        if (request.refresh_token == undefined || request.client_id == undefined) {
            throw new OAuth2Error(OAuth2ErrorCode.INVALID_REQUEST, $ts`The refresh_token grant needs a refresh_token and a client_id.`);
        }
        const refused: OAuth2Error = new OAuth2Error(
            OAuth2ErrorCode.INVALID_GRANT,
            $ts`The refresh token is not valid, has expired or was used.`
        );
        const token: OAuth2RefreshToken | undefined = await this.refreshTokenRepository.findOne({
            where: { value: await this.hashService.hash(request.refresh_token, { strategy: Sha256HashStrategy }) },
            required: false
        });
        if (token == undefined || new Date(token.expiresAt).getTime() <= Date.now() || token.clientId !== request.client_id) {
            throw refused;
        }
        // marked rather than deleted, so that a token presented a second time is known as one: whoever holds a copy
        // of it got it somewhere they should not have, and the grant ends for both (OAuth 2.1, 4.3.1). By a filter,
        // so that of two refreshes at once only one goes on
        const marked: number = token.usedAt == undefined
            ? await this.refreshTokenRepository.updateAll({ id: token.id, usedAt: null }, { usedAt: new Date() })
            : 0;
        const apiKey: ApiKey | undefined = await this.apiKeyService.findActiveById(token.apiKeyId);
        if (marked !== 1) {
            if (apiKey != undefined) {
                await this.apiKeyService.revoke(apiKey.userId, apiKey.id, undefined);
            }
            throw refused;
        }
        if (apiKey == undefined) {
            throw refused;
        }
        const resource: string[] = this.validateTokenResource(token.resource, request.resource);
        return {
            apiKey,
            resource,
            refreshToken: await this.createRefreshToken(options, apiKey, token.clientId, token.resource)
        };
    }

    /**
     * Gets the options of the grant.
     * @param endpoint - Where the routes answer.
     * @returns The options.
     * @throws An OAuth2Error `unsupported_grant_type` when the application does not issue tokens for the grant.
     */
    private getOptions(endpoint: AuthorizationServerEndpoint): Required<AuthorizationCodeOptions> {
        if (endpoint.authorizationCode == undefined) {
            throw new OAuth2Error(OAuth2ErrorCode.UNSUPPORTED_GRANT_TYPE, $ts`Tokens are not issued for the authorization code grant.`);
        }
        return endpoint.authorizationCode;
    }

    /**
     * Checks the permissions a person grants a client: tenant permissions, as the grant acts in one tenant.
     * @param permissions - The permissions.
     * @returns The permissions.
     * @throws A BadRequestError when there are none, or one is not a declared tenant permission.
     */
    private validatePermissions(permissions: string[]): Permission[] {
        const roleService: RoleServiceInterface = inject(ZIBRI_DI_TOKENS.ROLE_SERVICE);
        const declared: Permission[] = permissions.filter(permission => roleService.isPermission(permission));
        const undeclared: string | undefined = permissions.find(permission => !roleService.isPermission(permission));
        if (undeclared != undefined) {
            throw new BadRequestError($ts`The permission '${undeclared}' is not declared.`);
        }
        if (!declared.length) {
            throw new BadRequestError($ts`A client needs to be granted at least one permission.`);
        }
        return declared;
    }

    /**
     * Resolves a request a person has not decided on yet.
     * @param id - Its id.
     * @param transaction - The transaction to read in, if any.
     * @returns The request.
     * @throws A NotFoundError when there is none, it was decided on, or it expired.
     */
    private async resolvePendingRequest(id: string, transaction: RepositoryTransaction | undefined): Promise<OAuth2AuthorizationRequest> {
        const request: OAuth2AuthorizationRequest | undefined = UUIDUtilities.isUuid(id)
            ? await this.requestRepository.findOne({ where: { id, apiKeyId: null }, required: false, transaction })
            : undefined;
        if (request == undefined || new Date(request.expiresAt).getTime() <= Date.now()) {
            throw new NotFoundError($ts`The authorization request does not exist or has expired.`);
        }
        return request;
    }

    /**
     * Creates the next refresh token of a grant, and extends its api key as far.
     * @param options - The options of the grant.
     * @param apiKey - The api key the person granted.
     * @param clientId - The client.
     * @param resource - Who the tokens are for.
     * @returns The refresh token.
     */
    private async createRefreshToken(
        options: Required<AuthorizationCodeOptions>,
        apiKey: ApiKey,
        clientId: string,
        resource: string[]
    ): Promise<string> {
        const value: string = randomBytes(32).toString('base64url');
        const expiresAt: Date = new Date(Date.now() + options.refreshTokenExpiresInMs);
        await this.refreshTokenRepository.create({ value, apiKeyId: apiKey.id, clientId, resource, expiresAt });
        // the key lasts as long as its last refresh token, so that one nobody refreshes any more expires, and is shown
        // to expire, beside the other keys of its user
        await this.apiKeyRepository.updateAll({ id: apiKey.id }, { expiresAt });
        return value;
    }

    /**
     * Checks the client of a request at the authorization endpoint.
     * @param options - The options of the grant.
     * @param clientId - The client, by the url of its metadata document.
     * @returns The client.
     * @throws An AuthorizationRefusal when there is none, or it is not one of `allowedClientIdMetadataUrls`.
     */
    private validateClientId(options: Required<AuthorizationCodeOptions>, clientId: string | undefined): string {
        if (clientId == undefined) {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.INVALID_REQUEST,
                description: $ts`The request names no client_id.`,
                client: undefined
            });
        }
        if (!options.allowedClientIdMetadataUrls.includes(clientId)) {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.UNAUTHORIZED_CLIENT,
                description: $ts`The client "${clientId}" may not ask for access.`,
                client: undefined
            });
        }
        return clientId;
    }

    /**
     * Reads the metadata document of a client, at the url that is its id.
     * @param clientId - The client.
     * @returns What the document says.
     * @throws An AuthorizationRefusal when it cannot be read, or does not describe the client as one that authenticates
     * with nothing but its refresh tokens.
     */
    private async resolveClientMetadata(clientId: string): Promise<ClientMetadata> {
        const refused: AuthorizationRefusalError = new AuthorizationRefusalError({
            error: OAuth2ErrorCode.INVALID_CLIENT,
            description: $ts`The metadata document of the client "${clientId}" could not be read.`,
            client: undefined
        });
        let document: unknown;
        try {
            // with the deadline and the size limit of every request of the client, and no redirect: the document is
            // at the url that is the client's id (draft-ietf-oauth-client-id-metadata-document, 4)
            const response: Response = await inject(ZIBRI_DI_TOKENS.HTTP_CLIENT).fetchForLibrary(clientId, {
                method: 'GET',
                headers: { [KnownHeader.ACCEPT]: MimeType.JSON },
                redirect: 'error'
            });
            document = response.ok ? await response.json() : undefined;
        }
        catch {
            throw refused;
        }
        if (
            typeof document !== 'object'
            || document == undefined
            || !('client_id' in document)
            || document.client_id !== clientId
            || !('redirect_uris' in document)
            || !Array.isArray(document.redirect_uris)
        ) {
            throw refused;
        }
        // a client with a secret of its own is one the grant cannot authenticate, since nobody gave it one
        if ('token_endpoint_auth_method' in document && document.token_endpoint_auth_method !== 'none') {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.UNAUTHORIZED_CLIENT,
                description: $ts`The client "${clientId}" needs to authenticate with nothing but its tokens.`,
                client: undefined
            });
        }
        return {
            clientName: 'client_name' in document && typeof document.client_name === 'string' ? document.client_name : undefined,
            redirectUris: document.redirect_uris.filter((uri: unknown): uri is string => typeof uri === 'string')
        };
    }

    /**
     * Checks that the redirect uri of a request at the authorization endpoint is one of the client's.
     * @param metadata - What the client's metadata document says.
     * @param redirectUri - The redirect uri.
     * @returns The redirect uri.
     * @throws An AuthorizationRefusal when it is missing, or not one the document lists.
     */
    private validateRedirectUri(metadata: ClientMetadata, redirectUri: string | undefined): string {
        // compared as it is written, as the client registered it (RFC 9700, 2.1)
        if (redirectUri == undefined || !metadata.redirectUris.includes(redirectUri)) {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.INVALID_REQUEST,
                description: $ts`The redirect_uri needs to be one the metadata document of the client lists.`,
                client: undefined
            });
        }
        return redirectUri;
    }

    /**
     * Checks the response type and the PKCE challenge of a request at the authorization endpoint.
     * @param parameters - The request.
     * @param client - Where the client is sent a refusal.
     * @returns The challenge.
     * @throws An AuthorizationRefusal when the response type is not `code`, or the challenge is missing or not one of
     * S256.
     */
    private validateChallenge(parameters: AuthorizationRequestParameters, client: RefusedAuthorization['client']): string {
        if (parameters.responseType !== 'code') {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.UNSUPPORTED_RESPONSE_TYPE,
                description: $ts`The response_type needs to be code.`,
                client
            });
        }
        // S256 only, as OAuth 2.1 recommends: a plain challenge is the verifier itself
        if (
            parameters.codeChallengeMethod !== 'S256'
            || parameters.codeChallenge == undefined
            || !S256_CHALLENGE.test(parameters.codeChallenge)
        ) {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.INVALID_REQUEST,
                description: $ts`The request needs a code_challenge made with the code_challenge_method S256.`,
                client
            });
        }
        return parameters.codeChallenge;
    }

    /**
     * Checks who the tokens of a request at the authorization endpoint are for.
     * @param endpoint - Where the routes answer, and the services tokens may be issued for.
     * @param resource - Who the client asks the tokens to be for.
     * @param client - Where the client is sent a refusal.
     * @returns Who the tokens are for, empty for the application.
     * @throws An AuthorizationRefusal `invalid_target` when tokens are not issued for it.
     */
    private validateResource(
        endpoint: AuthorizationServerEndpoint,
        resource: string | undefined,
        client: RefusedAuthorization['client']
    ): string[] {
        if (resource == undefined) {
            return [];
        }
        if (![endpoint.issuer, ...endpoint.resources].includes(resource)) {
            throw new AuthorizationRefusalError({
                error: OAuth2ErrorCode.INVALID_TARGET,
                description: $ts`Tokens are not issued for ${resource}.`,
                client
            });
        }
        return [resource];
    }

    /**
     * Who the tokens a client asks for at the token endpoint are for: those it asks for, each one the grant is for, or
     * all the grant is for (RFC 8707, 2.2).
     * @param granted - Who the grant is for.
     * @param requested - Who the client asks the token to be for.
     * @returns Who the token is for.
     * @throws An OAuth2Error `invalid_target` when the client asks for one the grant is not for.
     */
    private validateTokenResource(granted: string[], requested: string[] | undefined): string[] {
        if (!requested?.length) {
            return granted;
        }
        const refused: string[] = requested.filter(resource => !granted.includes(resource));
        if (refused.length) {
            throw new OAuth2Error(OAuth2ErrorCode.INVALID_TARGET, $ts`The grant is not for ${refused.join(', ')}.`);
        }
        return requested;
    }

    /**
     * The url a client is sent its answer at: its redirect uri, with the answer, its state and the issuer in the
     * query (RFC 9207).
     * @param endpoint - Where the routes answer.
     * @param client - The redirect uri and the state of the request.
     * @param answer - The answer.
     * @returns The url.
     */
    private toClientUrl(
        endpoint: AuthorizationServerEndpoint,
        client: ClientRedirect,
        answer: Record<string, string>
    ): string {
        return this.toUrl(client.redirectUri, {
            ...answer,
            ...client.state == undefined ? {} : { state: client.state },
            iss: endpoint.issuer
        });
    }

    /**
     * Adds parameters to the query of a url.
     * @param url - The url.
     * @param parameters - The parameters.
     * @returns The url with them.
     */
    private toUrl(url: string, parameters: Record<string, string>): string {
        const result: URL = new URL(url);
        for (const [name, value] of Object.entries(parameters)) {
            result.searchParams.set(name, value);
        }
        return result.toString();
    }
}

/**
 * Thrown while a request at the authorization endpoint is checked, to send the person on with the refusal.
 */
class AuthorizationRefusalError extends Error {
    constructor(readonly refused: RefusedAuthorization, options?: ErrorOptions) {
        super(refused.description, options);
        this.name = 'AuthorizationRefusalError';
    }
}
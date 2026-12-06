import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { InternalError } from '../../error-handling/internal-error.model';
import { GlobalRegistry } from '../../global/global-registry';
import { HttpStatus } from '../../http/http-status.enum';
import { JsonResponse } from '../../http/json-response.model';
import { KnownHeader } from '../../http/known-header.enum';
import { MimeType } from '../../http/mime-type.enum';
import { RedirectResponse } from '../../http/redirect-response.model';
import { Response } from '../../open-api/decorators/response.decorator';
import { RateLimited } from '../../rate-limiting/decorators/rate-limited.decorator';
import { ControllerUtilities } from '../../routing/controller.utilities';
import { Body } from '../../routing/decorators/body.decorator';
import { Get } from '../../routing/decorators/get.decorator';
import { Param } from '../../routing/decorators/param.decorator';
import { Post } from '../../routing/decorators/post.decorator';
import { Newable } from '../../types/newable.type';
import { Ms } from '../../utilities/ms';
import { UrlUtilities } from '../../utilities/url.utilities';
import { Auth } from '../decorators/auth.decorator';
import { ZibriServiceAccountPlatformPermissions } from '../service-account/zibri-service-account-permissions.model';
import { AuthorizationCodeServiceInterface } from './authorization-code/authorization-code-service.interface';
import { AuthorizationConsent } from './authorization-code/authorization-consent.model';
import { AuthorizationDecision } from './authorization-code/authorization-decision.model';
import { PendingAuthorizationRequest } from './authorization-code/pending-authorization-request.model';
import { AuthorizationServerControllerClass } from './authorization-server-controller-class.type';
import { AuthorizationServerControllerOptions } from './authorization-server-controller-options.model';
import { AuthorizationServerEndpoint } from './authorization-server-endpoint.model';
import { type AuthorizationServerServiceInterface } from './authorization-server-service.interface';
import { IntrospectionResponse } from './introspection-response.model';
import { TokenPresentation } from './token-presentation.model';
import { TokenRequest } from './token-request.model';
import { TokenResponse } from './token-response.model';

/**
 * What a response holding a token, or what one says, carries besides its body: no cache in between
 * may keep it (RFC 6749, 5.1).
 */
const NO_STORE_HEADERS: Record<string, string> = { [KnownHeader.CACHE_CONTROL]: 'no-store', [KnownHeader.PRAGMA]: 'no-cache' };

// eslint-disable-next-line jsdoc/require-returns
/**
 * Defines the routes of an OAuth2 authorization server below the path of the controller that extends
 * it: `/token`, where a client exchanges its api key for an access token (RFC 6749, 4.4), `/introspect`,
 * where a resource server asks whether a token is active (RFC 7662), and `/revoke`, where a token is
 * revoked (RFC 7009). What the server is and where its routes are is published at
 * `/.well-known/oauth-authorization-server` (RFC 8414).
 * @param options - Who may introspect, and the services tokens may be issued for besides the application.
 */
export function AuthorizationServerController(
    options: AuthorizationServerControllerOptions
): AuthorizationServerControllerClass {
    // every route authenticates its caller itself, the way OAuth2 says: a client by its credentials,
    // and a revocation by the token it holds. Skipped on each route rather than on this class, as the
    // application registers a class extending it, which a skip of the class doesn't reach, and its
    // `defaultAuth` would ask for a login. `allowRedundant` for the reason AuthController gives
    // eslint-disable-next-line jsdoc/require-jsdoc
    class Temp {
        /**
         * What the routes allow, which also marks the class as the authorization server's.
         */
        static readonly authorizationServerOptions: AuthorizationServerControllerOptions = options;

        private get authorizationServerService(): AuthorizationServerServiceInterface {
            return inject(ZIBRI_DI_TOKENS.AUTHORIZATION_SERVER_SERVICE);
        }

        /**
         * Where the routes answer: below the application's `baseUrl`, followed by the path of the
         * controller extending this one.
         * @returns The routes, and what they allow.
         */
        static resolveEndpoint(this: Newable<object>): AuthorizationServerEndpoint {
            return toEndpoint(this, options);
        }

        private get endpoint(): AuthorizationServerEndpoint {
            return toEndpoint(this.constructor, options);
        }

        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.skip({ allowRedundant: true })
        @RateLimited(ZIBRI_DI_TOKENS.AUTH_RATE_LIMITER)
        @Response.object(TokenResponse)
        @Post('/token')
        async token(
            // optional, like every field of it, so that what is missing is answered the way OAuth2 says
            @Body(TokenRequest, { type: MimeType.FORM_URL_ENCODED, allowAdditionalProperties: true, required: false })
            request: TokenRequest | undefined,
            @Param.header(KnownHeader.AUTHORIZATION, { type: 'string', required: false })
            authorization: string | undefined
        ): Promise<JsonResponse<TokenResponse>> {
            const response: TokenResponse = await this.authorizationServerService.issueToken(this.endpoint, request ?? {}, authorization);
            return JsonResponse.of(response, { headers: NO_STORE_HEADERS });
        }

        // not rate limited like the routes that authenticate a client for the first time: a resource
        // server asks for every request it is sent, and it authenticates before anything is answered
        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.skip({ allowRedundant: true })
        @Response.object(IntrospectionResponse)
        @Post('/introspect')
        async introspect(
            @Body(TokenPresentation, { type: MimeType.FORM_URL_ENCODED, allowAdditionalProperties: true, required: false })
            presentation: TokenPresentation | undefined,
            @Param.header(KnownHeader.AUTHORIZATION, { type: 'string', required: false })
            authorization: string | undefined
        ): Promise<JsonResponse<IntrospectionResponse>> {
            const response: IntrospectionResponse = await this.authorizationServerService.introspect(
                this.endpoint,
                presentation ?? {},
                authorization
            );
            return JsonResponse.of(response, { headers: NO_STORE_HEADERS });
        }

        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.skip({ allowRedundant: true })
        @RateLimited(ZIBRI_DI_TOKENS.AUTH_RATE_LIMITER)
        @Response.empty({ status: HttpStatus.OK, mimeTypes: [MimeType.JSON] })
        @Post('/revoke')
        async revoke(
            @Body(TokenPresentation, { type: MimeType.FORM_URL_ENCODED, allowAdditionalProperties: true, required: false })
            presentation: TokenPresentation | undefined,
            @Param.header(KnownHeader.AUTHORIZATION, { type: 'string', required: false })
            authorization: string | undefined
        ): Promise<void> {
            await this.authorizationServerService.revoke(this.endpoint, presentation ?? {}, authorization);
        }
    }
    // a released controller gains no route by itself: the routes of the authorization code grant are there only for an
    // application that turns it on
    return options.authorizationCode == undefined ? Temp : withAuthorizationCodeRoutes(Temp, options);
}

/**
 * Adds the routes of the authorization code grant to the routes of an authorization server: `/authorize`, where a
 * client sends a person (RFC 6749, 4.1.1), and the routes of the consent page, where the person reads what the client
 * asks for and decides.
 * @param Base - The class of the other routes.
 * @param options - What the routes allow.
 * @returns The class with the routes.
 */
// eslint-disable-next-line typescript/explicit-function-return-type
function withAuthorizationCodeRoutes<BaseClass extends AuthorizationServerControllerClass>(
    Base: BaseClass,
    options: AuthorizationServerControllerOptions
) {
    // eslint-disable-next-line jsdoc/require-jsdoc
    class WithAuthorizationCode extends Base {
        private get authorizationCodeService(): AuthorizationCodeServiceInterface {
            return inject(ZIBRI_DI_TOKENS.AUTHORIZATION_CODE_SERVICE);
        }

        // public by definition: the person arrives from the client, and logs in at the consent page it is sent on to.
        // Limited like the other routes taking requests of anybody, as it reads the metadata document of the client
        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.skip({ allowRedundant: true })
        @RateLimited(ZIBRI_DI_TOKENS.AUTH_RATE_LIMITER)
        @Response.redirect()
        @Get('/authorize')
        async authorize(
            @Param.query('response_type', { type: 'string', required: false })
            responseType: string | undefined,
            @Param.query('client_id', { type: 'string', required: false })
            clientId: string | undefined,
            @Param.query('redirect_uri', { type: 'string', required: false })
            redirectUri: string | undefined,
            @Param.query('state', { type: 'string', required: false })
            state: string | undefined,
            @Param.query('scope', { type: 'string', required: false })
            scope: string | undefined,
            @Param.query('code_challenge', { type: 'string', required: false })
            codeChallenge: string | undefined,
            @Param.query('code_challenge_method', { type: 'string', required: false })
            codeChallengeMethod: string | undefined,
            @Param.query('resource', { type: 'string', required: false })
            resource: string | undefined
        ): Promise<RedirectResponse> {
            return RedirectResponse.to(await this.authorizationCodeService.startAuthorization(
                toEndpoint(this.constructor, options),
                { responseType, clientId, redirectUri, state, scope, codeChallenge, codeChallengeMethod, resource }
            ));
        }

        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.isLoggedIn()
        @Response.error(HttpStatus.NOT_FOUND)
        @Response.object(PendingAuthorizationRequest)
        @Get('/authorization-requests/:authorizationRequestId')
        async findAuthorizationRequest(
            @Param.path('authorizationRequestId', { type: 'string', format: 'uuid' })
            authorizationRequestId: string
        ): Promise<PendingAuthorizationRequest> {
            return await this.authorizationCodeService.findPendingRequest(authorizationRequestId);
        }

        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.hasPlatformPermission(ZibriServiceAccountPlatformPermissions.SERVICE_ACCOUNTS_MANAGE)
        // a grant is a way in that outlives every login, as an api key is
        @Auth.require2fa({ reauth: true })
        @Response.error(HttpStatus.BAD_REQUEST)
        @Response.error(HttpStatus.NOT_FOUND)
        @Response.object(AuthorizationDecision)
        @Post('/authorization-requests/:authorizationRequestId/consent')
        async consent(
            @Param.path('authorizationRequestId', { type: 'string', format: 'uuid' })
            authorizationRequestId: string,
            @Body(AuthorizationConsent)
            consent: AuthorizationConsent
        ): Promise<AuthorizationDecision> {
            return await this.authorizationCodeService.consent(toEndpoint(this.constructor, options), authorizationRequestId, consent);
        }

        // anybody logged in, as refusing only takes access away, and a person who may not consent is sent back too
        // eslint-disable-next-line jsdoc/require-jsdoc
        @Auth.isLoggedIn()
        @Response.error(HttpStatus.NOT_FOUND)
        @Response.object(AuthorizationDecision)
        @Post('/authorization-requests/:authorizationRequestId/deny')
        async deny(
            @Param.path('authorizationRequestId', { type: 'string', format: 'uuid' })
            authorizationRequestId: string
        ): Promise<AuthorizationDecision> {
            return await this.authorizationCodeService.deny(toEndpoint(this.constructor, options), authorizationRequestId);
        }
    }
    return WithAuthorizationCode;
}

/**
 * Where the routes of a controller answer: below the application's `baseUrl`, followed by the path of
 * the controller.
 * @param controller - The controller extending the one `AuthorizationServerController` defined.
 * @param options - What its routes allow.
 * @returns The routes, and what they allow.
 * @throws When the application has no `baseUrl` yet.
 */
function toEndpoint(
    controller: Function,
    options: AuthorizationServerControllerOptions
): AuthorizationServerEndpoint {
    const baseUrl: string | undefined = GlobalRegistry.getAppData('baseUrl');
    if (baseUrl == undefined) {
        throw new InternalError('The issuer of the authorization server is the baseUrl of the application, which is not set.');
    }
    return {
        issuer: UrlUtilities.withoutTrailingSlashes(baseUrl),
        url: ControllerUtilities.resolveUrl(controller),
        introspectionPermission: options.introspectionPermission,
        resources: options.resources,
        maxClientAssertionLifetimeInMs: options.maxClientAssertionLifetimeInMs ?? Ms.HOUR,
        acceptedClockSkewInMs: options.acceptedClockSkewInMs ?? Ms.MINUTE,
        accessTokenExpiresInMs: options.accessTokenExpiresInMs,
        authorizationCode: options.authorizationCode == undefined
            ? undefined
            : {
                authorizationRequestExpiresInMs: Ms.MINUTE * 10,
                codeExpiresInMs: Ms.MINUTE,
                ...options.authorizationCode
            }
    };
}

/**
 * Checks whether a controller class was defined by `AuthorizationServerController`.
 * @param value - The class.
 * @returns True when it was.
 */
export function isAuthorizationServerControllerClass(value: unknown): value is AuthorizationServerControllerClass {
    return typeof value === 'function'
        && 'authorizationServerOptions' in value
        && 'resolveEndpoint' in value
        && typeof value.resolveEndpoint === 'function';
}
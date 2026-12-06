import { Property } from '../../entity/decorators/property.decorator';
import { OAuth2ClientCredentials } from './oauth2-client-credentials.model';

/**
 * What a client sends to the token endpoint (RFC 6749, 4.1.3, 4.4.2 and 6).
 */
export class TokenRequest extends OAuth2ClientCredentials {
    /**
     * How the client asks for a token: `client_credentials`, or `authorization_code` and `refresh_token` where the
     * authorization code grant is turned on.
     */
    @Property.string({ required: false })
    grant_type?: string;

    /**
     * The permissions the token may use, separated by spaces. All the client's api key may use when
     * left out.
     */
    @Property.string({ required: false })
    scope?: string;

    /**
     * The services the token is for (RFC 8707). The application itself when left out.
     */
    @Property.array({ items: { type: 'string' }, required: false })
    resource?: string[];

    /**
     * The authorization code, for the `authorization_code` grant.
     */
    @Property.string({ required: false })
    code?: string;

    /**
     * The PKCE verifier whose challenge the authorization request carried (RFC 7636), for the `authorization_code`
     * grant.
     */
    @Property.string({ required: false })
    code_verifier?: string;

    /**
     * The redirect uri of the authorization request, for the `authorization_code` grant.
     */
    @Property.string({ required: false })
    redirect_uri?: string;

    /**
     * The refresh token, for the `refresh_token` grant.
     */
    @Property.string({ required: false })
    refresh_token?: string;
}
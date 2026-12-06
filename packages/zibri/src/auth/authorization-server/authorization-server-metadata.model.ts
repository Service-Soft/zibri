import { Property } from '../../entity/decorators/property.decorator';

/**
 * What the authorization server publishes about itself (RFC 8414), for clients and resource servers
 * to find its endpoints and keys by its issuer.
 */
export class AuthorizationServerMetadata {
    /**
     * Who issues the tokens: the application's `baseUrl`.
     */
    @Property.string()
    issuer!: string;

    /**
     * Where a client sends a person to be granted access, when the authorization code grant is turned on.
     */
    @Property.string({ required: false })
    authorization_endpoint?: string;

    /**
     * Where a client asks for a token.
     */
    @Property.string()
    token_endpoint!: string;

    /**
     * Where a resource server asks whether a token is active.
     */
    @Property.string()
    introspection_endpoint!: string;

    /**
     * Where a token is revoked.
     */
    @Property.string()
    revocation_endpoint!: string;

    /**
     * Where the keys tokens are signed with are published, when they are.
     */
    @Property.string({ required: false })
    jwks_uri?: string;

    /**
     * The response types of the authorization endpoint: `code`, or none without the authorization code grant.
     */
    @Property.array({ items: { type: 'string' } })
    response_types_supported!: string[];

    /**
     * How a client may ask for a token.
     */
    @Property.array({ items: { type: 'string' } })
    grant_types_supported!: string[];

    /**
     * How a client may authenticate at the token endpoint.
     */
    @Property.array({ items: { type: 'string' } })
    token_endpoint_auth_methods_supported!: string[];

    /**
     * How a PKCE challenge may be made (RFC 7636): `S256`, when the authorization code grant is turned on.
     */
    @Property.array({ items: { type: 'string' }, required: false })
    code_challenge_methods_supported?: string[];

    /**
     * Whether a client names itself by the url of its metadata document (draft-ietf-oauth-client-id-metadata-document),
     * when the authorization code grant is turned on.
     */
    @Property.boolean({ required: false })
    client_id_metadata_document_supported?: boolean;

    /**
     * Whether the answers of the authorization endpoint name the issuer (RFC 9207), when the authorization code grant
     * is turned on.
     */
    @Property.boolean({ required: false })
    authorization_response_iss_parameter_supported?: boolean;

    /**
     * What a jwt a client signs to authenticate may be signed with.
     */
    @Property.array({ items: { type: 'string' } })
    token_endpoint_auth_signing_alg_values_supported!: string[];

    /**
     * How a client may authenticate at the introspection endpoint.
     */
    @Property.array({ items: { type: 'string' } })
    introspection_endpoint_auth_methods_supported!: string[];

    /**
     * How a client may authenticate at the revocation endpoint: as at the token endpoint, or not at all.
     */
    @Property.array({ items: { type: 'string' } })
    revocation_endpoint_auth_methods_supported!: string[];

    /**
     * Whether tokens issued over a client certificate are bound to it (RFC 8705).
     */
    @Property.boolean()
    tls_client_certificate_bound_access_tokens!: boolean;

    /**
     * What a DPoP proof may be signed with (RFC 9449).
     */
    @Property.array({ items: { type: 'string' } })
    dpop_signing_alg_values_supported!: string[];
}
import { BaseEntity } from '../../../entity/base-entity.model';
import { Entity } from '../../../entity/decorators/entity.decorator';
import { Property } from '../../../entity/decorators/property.decorator';
import { OmitClass } from '../../../entity/omit-class.model';
import type { HashString } from '../../hash/hash.utilities';
import { Sha256HashStrategy } from '../../hash/strategies/sha256.hash-strategy';

/**
 * A request of a client at the authorization endpoint, kept while a person decides on it, and its authorization
 * code once they consented, until the client exchanges it or it expires.
 */
// not backed up: a request is decided within minutes, and a restored one would be a code that works twice
@Entity({ tenant: 'shared', allowOrphan: true, expiresBy: 'expiresAt', backedUp: false })
export class OAuth2AuthorizationRequest extends BaseEntity {
    /**
     * The client, by the url of its client ID metadata document.
     */
    @Property.string()
    clientId!: string;

    /**
     * The name the client gives itself in its metadata document, or its host when it gives none.
     */
    @Property.string()
    clientName!: string;

    /**
     * Where the client is sent the answer, one of the redirect uris of its metadata document.
     */
    @Property.string()
    redirectUri!: string;

    /**
     * What the client sent to be handed back with the answer, if anything.
     */
    @Property.string({ required: false })
    state: string | undefined | null;

    /**
     * The S256 challenge of the client's PKCE verifier (RFC 7636).
     */
    @Property.string()
    codeChallenge!: string;

    /**
     * The permissions the client asked for, empty when it asked for none.
     */
    @Property.array({ items: { type: 'string' } })
    scope!: string[];

    /**
     * Who the tokens are for (RFC 8707), empty for the application.
     */
    @Property.array({ items: { type: 'string' } })
    resource!: string[];

    /**
     * The authorization code, hashed, once a person consented. Never part of an answer.
     */
    // findable because the strategy is deterministic, like the value of an api key: the code arrives on its own
    @Property.string({ unique: true, hash: { strategy: Sha256HashStrategy }, password: false, exclude: true, required: false })
    code: HashString | undefined | null;

    /**
     * The api key the person granted the client, once they consented.
     */
    @Property.string({ format: 'uuid', required: false })
    apiKeyId: string | undefined | null;

    /**
     * When the person can no longer decide, or, once they consented, when the code can no longer be exchanged.
     */
    @Property.date()
    expiresAt!: Date;
}

/**
 * Data for storing a request at the authorization endpoint.
 */
export class OAuth2AuthorizationRequestCreateData extends OmitClass(OAuth2AuthorizationRequest, ['id', 'code', 'apiKeyId']) {}

/**
 * Data for recording that a person consented to a request at the authorization endpoint.
 */
export class OAuth2AuthorizationRequestConsentData extends OmitClass(OAuth2AuthorizationRequest, ['id', 'code']) {
    /**
     * The authorization code as it is handed to the client, before the hook hashes it.
     */
    @Property.string({ unique: true, hash: { strategy: Sha256HashStrategy }, password: false })
    code!: string;
}
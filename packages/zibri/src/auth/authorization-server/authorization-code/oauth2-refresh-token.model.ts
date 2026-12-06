import { BaseEntity } from '../../../entity/base-entity.model';
import { Entity } from '../../../entity/decorators/entity.decorator';
import { Property } from '../../../entity/decorators/property.decorator';
import { OmitClass } from '../../../entity/omit-class.model';
import type { HashString } from '../../hash/hash.utilities';
import { Sha256HashStrategy } from '../../hash/strategies/sha256.hash-strategy';

/**
 * A refresh token of a client a person granted an api key at the authorization endpoint. Each one is used once, and
 * kept until it expires, so that a used one presented again ends the grant.
 */
// not backed up, like the revoked access tokens: a restore keeps the grants of now
@Entity({ tenant: 'shared', allowOrphan: true, expiresBy: 'expiresAt', backedUp: false })
export class OAuth2RefreshToken extends BaseEntity {
    /**
     * The token, hashed. Never part of an answer.
     */
    @Property.string({ unique: true, hash: { strategy: Sha256HashStrategy }, password: false, exclude: true })
    value!: HashString;

    /**
     * The api key the person granted.
     */
    @Property.string({ format: 'uuid' })
    apiKeyId!: string;

    /**
     * The client the key was granted to, by the url of its client ID metadata document.
     */
    @Property.string()
    clientId!: string;

    /**
     * Who the tokens are for (RFC 8707), empty for the application.
     */
    @Property.array({ items: { type: 'string' } })
    resource!: string[];

    /**
     * When the token was exchanged for a new one, or null while it was not.
     */
    @Property.date({ required: false })
    usedAt: Date | undefined | null;

    /**
     * When the token stops working.
     */
    @Property.date()
    expiresAt!: Date;
}

/**
 * Data for storing a refresh token.
 */
export class OAuth2RefreshTokenCreateData extends OmitClass(OAuth2RefreshToken, ['id', 'value', 'usedAt']) {
    /**
     * The token as it is handed to the client, before the hook hashes it.
     */
    @Property.string({ unique: true, hash: { strategy: Sha256HashStrategy }, password: false })
    value!: string;
}
import { Property } from '../../../entity/decorators/property.decorator';

/**
 * A request at the authorization endpoint a person decides on, as the consent page shows it.
 */
export class PendingAuthorizationRequest {
    /**
     * The id the consent page was sent with.
     */
    @Property.string({ format: 'uuid' })
    id!: string;

    /**
     * The client, by the url of its client ID metadata document.
     */
    @Property.string()
    clientId!: string;

    /**
     * The name the client gives itself, or its host when it gives none.
     */
    @Property.string()
    clientName!: string;

    /**
     * The host the answer is sent to, which tells the person where the access goes.
     */
    @Property.string()
    redirectHost!: string;

    /**
     * The permissions the client asked for, empty when it asked for none.
     */
    @Property.array({ items: { type: 'string' } })
    scope!: string[];

    /**
     * When the person can no longer decide.
     */
    @Property.date()
    expiresAt!: Date;
}
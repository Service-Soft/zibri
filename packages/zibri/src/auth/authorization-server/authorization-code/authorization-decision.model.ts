import { Property } from '../../../entity/decorators/property.decorator';

/**
 * Where the consent page sends the person once they decided: back to the client, with the code or the refusal.
 */
export class AuthorizationDecision {
    /**
     * The redirect uri of the client, with the answer in its query.
     */
    @Property.string()
    redirectUrl!: string;
}
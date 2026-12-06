import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What a person grants a client at the consent page: a service account, in a tenant, with permissions of its roles.
 */
export class AuthorizationConsent {
    /**
     * The service account the client acts as.
     */
    @Property.string({ format: 'uuid' })
    serviceAccountId!: string;

    /**
     * The tenant the client acts in, one the service account is a member of.
     */
    @Property.string({ format: 'uuid' })
    tenantId!: string;

    /**
     * The permissions the client may use, each one a role of the service account carries in the tenant.
     */
    @Property.array({ items: { type: 'string' } })
    permissions!: string[];
}
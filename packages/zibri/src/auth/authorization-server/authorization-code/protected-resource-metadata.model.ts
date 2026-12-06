import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the application publishes about itself as a protected resource (RFC 9728), for clients that find the
 * authorization server they get a token at through it, such as the clients of MCP.
 */
export class ProtectedResourceMetadata {
    /**
     * Which resource it is: the application's `baseUrl`.
     */
    @Property.string()
    resource!: string;

    /**
     * The authorization servers its tokens are issued by: the application itself.
     */
    @Property.array({ items: { type: 'string' } })
    authorization_servers!: string[];

    /**
     * How a token is sent: in the authorization header.
     */
    @Property.array({ items: { type: 'string' } })
    bearer_methods_supported!: string[];

    /**
     * The name of the application, for a client to show.
     */
    @Property.string({ required: false })
    resource_name?: string;
}
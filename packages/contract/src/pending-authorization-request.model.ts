/**
 * A request of a client at the authorization endpoint a person decides on, as `GET
 * /authorization-requests/:authorizationRequestId` of the authorization server answers it for the consent page.
 */
export type PendingAuthorizationRequestModel = {
    /**
     * The id the consent page was sent with, in the query parameter `authorizationRequestId`.
     */
    id: string,
    /**
     * The client, by the url of its client ID metadata document.
     */
    clientId: string,
    /**
     * The name the client gives itself, or its host when it gives none.
     */
    clientName: string,
    /**
     * The host the answer is sent to, which tells the person where the access goes.
     */
    redirectHost: string,
    /**
     * The permissions the client asked for, empty when it asked for none.
     */
    scope: string[],
    /**
     * When the person can no longer decide, as an ISO string.
     */
    expiresAt: string
};

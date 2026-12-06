import { BadRequestError } from '../error-handling/errors/bad-request.error';
import { NotFoundError } from '../error-handling/errors/not-found.error';
import { ServiceUnavailableError } from '../error-handling/errors/service-unavailable.error';
import { HttpStatus } from '../http/http-status.enum';
import { CircuitOpenError } from '../http-client/circuit-open.error';
import { HttpClientError } from '../http-client/http-client.error';
import { $ts } from '../localization/translate.function';
import { WebDavForbiddenError } from './web-dav-forbidden.error';
import { WebDavNotFoundError } from './web-dav-not-found.error';

/**
 * Answers what a WebDAV server refused in a route with an error the caller can act on.
 */
export abstract class WebDavRouteErrorUtilities {
    /**
     * Resolves what a refusal of the WebDAV server is answered with in a route: a `404` for a path the server has
     * nothing at, a `400` for one the user of the connection may not reach or a request the server refused, and a `503`
     * for a server that cannot be reached.
     * @param error - What the call to the server failed with.
     * @returns The error of the route, or the error itself when it is none of the server.
     */
    static resolveRouteError(error: unknown): unknown {
        // an error of the http client is a 500 otherwise, which tells the caller nothing of what to change
        if (error instanceof WebDavNotFoundError) {
            return new NotFoundError($ts`The WebDAV server has nothing at the path.`, { cause: error });
        }
        if (error instanceof WebDavForbiddenError) {
            return new BadRequestError($ts`The WebDAV server refused the user of the connection access to the path.`, { cause: error });
        }
        const status: number | undefined = error instanceof HttpClientError ? error.responseData?.status : undefined;
        if (
            error instanceof CircuitOpenError
            || (error instanceof HttpClientError && (status == undefined || status >= HttpStatus.INTERNAL_SERVER_ERROR))
        ) {
            return new ServiceUnavailableError($ts`The WebDAV server cannot be reached.`, { cause: error });
        }
        return error instanceof HttpClientError
            ? new BadRequestError($ts`The WebDAV server refused the request with ${String(status)}.`, { cause: error })
            : error;
    }
}
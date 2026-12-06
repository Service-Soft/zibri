import { type BodySizeLimits } from './body-size-limits.model';
import { type HttpServerLimits } from './http-server-limits.model';

/**
 * The limits of the http server an application changes, via `ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS_INPUT`: each one
 * given replaces its default, and each one left out keeps it, the body sizes each on its own.
 */
export type HttpServerLimitsInput = Partial<Omit<HttpServerLimits, 'maxBodySizes'>> & {
    /**
     * The largest body of each kind, those left out at their defaults.
     */
    maxBodySizes?: Partial<BodySizeLimits>
};
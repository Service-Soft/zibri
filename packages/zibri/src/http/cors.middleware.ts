import { Request, RequestHandler } from 'express';

import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { InternalError } from '../error-handling/internal-error.model';
import { Header } from './header.type';
import { HttpMethod } from './http-method.enum';
import { KnownHeader } from './known-header.enum';

/**
 * An origin a browser page can be served from.
 *
 * Scheme and host, and a port when it is not the default one - which is exactly what a browser puts
 * in the origin header and therefore the only thing that can ever match. A bare host or a trailing
 * slash never matches anything, and the type refuses both.
 */
export type CorsOrigin = `https://${string}` | `http://${string}`;

/**
 * Which browser origins may call this api, and what they may send.
 *
 * Only relevant to browsers: cors is enforced by them and nothing else, so it decides what a page on
 * another origin may do with a user's credentials, not who can reach the api at all.
 */
export type CorsOptions = {
    /**
     * The origins a browser page may call this api from.
     *
     * `'*'` allows every one, which is right for an api that is public or is only ever called with a
     * token the calling page had to be handed explicitly. It is wrong as soon as the browser
     * attaches credentials by itself - see `credentials`.
     */
    origins: '*' | CorsOrigin[],
    /**
     * The methods a browser may use. Defaults to every method the framework can route.
     */
    methods?: HttpMethod[],
    /**
     * Request headers a browser may send **on top of** the ones the framework needs itself: the csrf
     * token, the two factor code, the trace context.
     */
    // additional rather than replacing: a list that replaced the framework's own headers would quietly
    // disable its features from a browser
    additionalAllowedHeaders?: Header[],
    /**
     * Response headers a browser page may read **on top of** the ones the framework answers with:
     * the csrf token, the rate limit headers, `retry-after`, the file name of a download, the trace
     * context.
     */
    additionalExposedHeaders?: Header[],
    /**
     * Whether a browser may send cookies and credentials it holds for this api.
     *
     * Required for cookie based auth from another origin, and refused together with `origins: '*'`:
     * a wildcard plus credentials means "any page anywhere may act as this user", which browsers
     * reject outright.
     */
    credentials?: boolean,
    /**
     * How long a browser may keep the answer to a preflight, before it asks again. Defaults to two
     * hours, the most Chromium keeps one for.
     */
    preflightMaxAgeInMs?: number
};

/**
 * How long a browser keeps the answer to a preflight by default: the most Chromium keeps one for.
 * Without the header it keeps it for five seconds, and every call the framework's clients make needs
 * one, since each carries a header of its own.
 */
const DEFAULT_PREFLIGHT_MAX_AGE_IN_MS: number = 2 * 60 * 60 * 1000;

// Locking it down is one option away, and has to be, because the right value depends on where the
// api is deployed rather than on the framework.
/**
 * The default: every origin, no credentials.
 *
 * Nothing a browser does on its own reaches an api under this - a page on another origin may send a
 * request, but no cookies are attached to it, so acting as a logged in user still needs a token that
 * page was given explicitly.
 */
export const defaultCorsOptions: CorsOptions = { origins: '*' };

/**
 * Builds the middleware that answers preflights and marks responses as cross origin readable.
 * @param options - Which origins may call, and what they may send.
 * @returns The middleware.
 * @throws When credentials are allowed for every origin, which no browser would honor anyway.
 */
export function corsMiddleware(options: CorsOptions): RequestHandler {
    if (options.credentials === true && options.origins === '*') {
        throw new InternalError([
            'cors was configured with credentials and origins "*", which browsers refuse:',
            'a wildcard origin cannot carry credentials, so this would not loosen anything - it would',
            'stop cookie based auth working from a browser entirely.',
            'List the origins that may send credentials instead.'
        ]);
    }

    const allowedMethods: string = (options.methods ?? Object.values(HttpMethod)).join(',');
    let allowedHeaders: string | undefined = undefined;
    let exposedHeaders: string | undefined = undefined;

    return (req, res, next) => {
        // resolved on the first request rather than here: the headers the framework needs are di
        // tokens so that they can be renamed, and nothing is registered yet while the application is
        // still being constructed. Every request is long after that.
        allowedHeaders ??= resolveCorsAllowedHeaders(options).join(', ');
        // a browser hides every response header a page did not ask to see, so headers the framework
        // answers *with* have to be listed as well. The csrf token is the one that matters: it is
        // reissued on the response whose session rotated, and a page that cannot read it goes on
        // sending the token that was just retired. A DPoP nonce likewise, which a page signs its next
        // proof with. The rate limit headers and retry-after tell a page when to try again, and
        // content-disposition the name of the file it downloaded
        exposedHeaders ??= [
            inject(ZIBRI_DI_TOKENS.CSRF_TOKEN_HEADER),
            KnownHeader.DPOP_NONCE,
            KnownHeader.TRACERESPONSE,
            KnownHeader.X_RATE_LIMIT_LIMIT,
            KnownHeader.X_RATE_LIMIT_REMAINING,
            KnownHeader.X_RATE_LIMIT_RESET,
            KnownHeader.RETRY_AFTER,
            KnownHeader.CONTENT_DISPOSITION,
            ...options.additionalExposedHeaders ?? []
        ].join(', ');

        if (options.origins !== '*') {
            // the answer depends on who asked, so a shared cache must not hand one origin's response
            // to another
            res.vary(KnownHeader.ORIGIN);
        }

        const origin: string | undefined = allowedOrigin(req, options);
        if (origin != undefined) {
            res.setHeader(KnownHeader.ACCESS_CONTROL_ALLOW_ORIGIN, origin);
            res.setHeader(KnownHeader.ACCESS_CONTROL_ALLOW_METHODS, allowedMethods);
            res.setHeader(KnownHeader.ACCESS_CONTROL_ALLOW_HEADERS, allowedHeaders);
            res.setHeader(KnownHeader.ACCESS_CONTROL_EXPOSE_HEADERS, exposedHeaders);
            if (options.credentials === true) {
                res.setHeader(KnownHeader.ACCESS_CONTROL_ALLOW_CREDENTIALS, 'true');
            }
        }

        // only an actual preflight is answered here, and a browser preflight always carries this
        // header. Anything else calling OPTIONS is asking what the endpoint supports, which express
        // answers with an allow header listing the methods that exist. Answering all of them here
        // replaced that with a blank 200 - for every path in the app, including ones that do not
        // exist at all.
        const isPreflight: boolean = req.method === HttpMethod.OPTIONS
            && req.headers[KnownHeader.ACCESS_CONTROL_REQUEST_METHOD] != undefined;
        if (isPreflight) {
            const maxAgeInMs: number = options.preflightMaxAgeInMs ?? DEFAULT_PREFLIGHT_MAX_AGE_IN_MS;
            res.setHeader(KnownHeader.ACCESS_CONTROL_MAX_AGE, String(Math.floor(maxAgeInMs / 1000)));
            res.sendStatus(200);
            return;
        }
        next();
    };
}

/**
 * The request headers a browser page of another origin may send: the ones the framework needs itself and the
 * `additionalAllowedHeaders` of the options. Resolved through the di tokens of the headers, so only once the
 * application is registered.
 * @param options - The cors of the application.
 * @returns The names of the headers.
 */
export function resolveCorsAllowedHeaders(options: CorsOptions): string[] {
    return [
        KnownHeader.CONTENT_TYPE,
        KnownHeader.AUTHORIZATION,
        KnownHeader.DPOP,
        inject(ZIBRI_DI_TOKENS.VERSION_HEADER),
        inject(ZIBRI_DI_TOKENS.CSRF_TOKEN_HEADER),
        inject(ZIBRI_DI_TOKENS.OTP_HEADER),
        inject(ZIBRI_DI_TOKENS.PASSKEY_HEADER),
        inject(ZIBRI_DI_TOKENS.EMAIL_CODE_HEADER),
        inject(ZIBRI_DI_TOKENS.SMS_CODE_HEADER),
        inject(ZIBRI_DI_TOKENS.RECOVERY_CODE_HEADER),
        inject(ZIBRI_DI_TOKENS.LOGIN_TICKET_HEADER),
        inject(ZIBRI_DI_TOKENS.API_KEY_HEADER),
        KnownHeader.TRACEPARENT,
        KnownHeader.TRACESTATE,
        // the header a request names its tenant by, if the tenant service reads one
        ...[inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).getTenantHeader?.()].filter(header => header != undefined),
        ...options.additionalAllowedHeaders ?? []
    ];
}

/**
 * The cors of the socket.io server of the websockets, the same as the one of the routes: socket.io answers the requests
 * of its path itself, before the middleware of the routes, and a connection starts with long polling, whose requests
 * a browser checks like those of a route. A connection that is a websocket from the start is not checked by browsers.
 * @param options - The cors of the application.
 * @returns The `cors` option of the socket.io server.
 */
export function resolveSocketIoCors(options: CorsOptions): SocketIoCorsOptions {
    return {
        // a browser sends the origin lowercase, and the cors of socket.io compares it as it is
        origin: options.origins === '*' ? '*' : options.origins.map(origin => origin.toLowerCase()),
        methods: [HttpMethod.GET, HttpMethod.POST],
        allowedHeaders: resolveCorsAllowedHeaders(options),
        credentials: options.credentials === true,
        maxAge: Math.floor((options.preflightMaxAgeInMs ?? DEFAULT_PREFLIGHT_MAX_AGE_IN_MS) / 1000)
    };
}

/**
 * The part of the `cors` option of a socket.io server zibri sets.
 */
export type SocketIoCorsOptions = {
    /**
     * The origins whose pages may connect.
     */
    origin: '*' | string[],
    /**
     * The methods of the long polling.
     */
    methods: HttpMethod[],
    /**
     * The request headers a page may send.
     */
    allowedHeaders: string[],
    /**
     * Whether a page may send the cookies of the api.
     */
    credentials: boolean,
    /**
     * How long a browser keeps the answer to a preflight, in seconds.
     */
    maxAge: number
};

/**
 * The origin to answer with, or undefined when this one may not read the response.
 *
 * An origin that is not allowed is not an error: the request still runs, and the browser is simply
 * never told it may hand the result to the page. Refusing it here would break every non browser
 * caller instead, none of which send an origin at all.
 * @param req - The request.
 * @param options - The configured origins.
 * @returns What to put in the allow origin header, if anything.
 */
function allowedOrigin(req: Request, options: CorsOptions): string | undefined {
    if (options.origins === '*') {
        return '*';
    }
    const origin: string | undefined = req.headers[KnownHeader.ORIGIN];
    // a browser sends the origin lowercase and compares the answer with what it sent, so a configured
    // origin is matched in any spelling and answered as the browser wrote it
    const matches: boolean = origin != undefined && options.origins.some(o => o.toLowerCase() === origin.toLowerCase());
    return matches ? origin : undefined;
}
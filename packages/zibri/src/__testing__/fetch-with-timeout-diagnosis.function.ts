import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { IncomingMessage, ServerResponse } from 'node:http';

import { RoundTripCounter } from 'zibri-testing';

/**
 * How often the event loop is looked at while a request runs, which is how finely a stall is measured.
 */
const HEARTBEAT_IN_MS: number = 10;

/**
 * How a request is sent, and what is told about it when it is not answered in time.
 */
export type FetchWithTimeoutDiagnosisOptions = {
    /**
     * How long the request is given, its body included.
     */
    timeoutInMs: number,
    /**
     * The round trips of the data source the server answers from, which are listed when the request is not answered:
     * the last of them is how far the server got with it.
     */
    roundTrips?: RoundTripCounter
};

/**
 * What node's http server publishes on the channels of a request it received and a response it finished.
 */
type HttpServerMessage = {
    request: IncomingMessage,
    response: ServerResponse
};

const REQUEST_START_CHANNEL: string = 'http.server.request.start';
const RESPONSE_FINISH_CHANNEL: string = 'http.server.response.finish';

/**
 * Fetches a url of a server in this process, and names what kept a request that was not answered in time: whether the
 * server received it, whether it began its response, how long the event loop was blocked meanwhile, and what the
 * server asked its data source meanwhile. A stalled machine shows as a blocked event loop, a hang as the round trip it
 * stopped after.
 * @param url - What to fetch.
 * @param init - How to fetch it.
 * @param options - How long it is given, and the round trips to list.
 * @returns The response, whose body is read within the same time.
 * @throws An error saying what kept the request once its time ran out, or whatever else failed it.
 */
export async function fetchWithTimeoutDiagnosis(
    url: string,
    init: RequestInit,
    options: FetchWithTimeoutDiagnosisOptions
): Promise<Response> {
    const method: string = init.method ?? 'GET';
    const { pathname, search } = new URL(url);
    let received: ServerResponse | undefined;
    let finished: boolean = false;
    // eslint-disable-next-line typescript/typedef
    const onRequestStart = (message: unknown): void => {
        if (isHttpServerMessage(message) && message.request.method === method && message.request.url === `${pathname}${search}`) {
            received = message.response;
            finished = false;
        }
    };
    // eslint-disable-next-line typescript/typedef
    const onResponseFinish = (message: unknown): void => {
        if (isHttpServerMessage(message) && message.response === received) {
            finished = true;
        }
    };
    // a heartbeat of its own rather than monitorEventLoopDelay, whose samples are taken on a timer of their own: the
    // timeout fired before it recorded the stall the timeout came out of, which read as no stall at all
    let lastBeatAt: number = performance.now();
    let longestGapInMs: number = 0;
    const heartbeat: NodeJS.Timeout = setInterval(() => {
        const now: number = performance.now();
        longestGapInMs = Math.max(longestGapInMs, now - lastBeatAt);
        lastBeatAt = now;
    }, HEARTBEAT_IN_MS);
    heartbeat.unref();
    subscribe(REQUEST_START_CHANNEL, onRequestStart);
    subscribe(RESPONSE_FINISH_CHANNEL, onResponseFinish);
    options.roundTrips?.reset();
    try {
        // the signal also ends reading the body, which is where a response that never finishes waits
        return await fetch(url, { ...init, signal: AbortSignal.timeout(options.timeoutInMs) });
    }
    catch (error) {
        // by its name: the DOMException of the timeout comes from node's own realm, which is no Error of a test's
        if (typeof error !== 'object' || error == undefined || !('name' in error) || error.name !== 'TimeoutError') {
            throw error;
        }
        throw new Error([
            `${method} ${pathname} was not answered within ${options.timeoutInMs} ms.`,
            resolveServerState(received, finished),
            // with the gap since the last beat, which is the stall still going on as the timeout fired
            `The event loop was blocked for at most ${Math.round(Math.max(longestGapInMs, performance.now() - lastBeatAt))} ms meanwhile.`,
            ...options.roundTrips == undefined
                ? []
                : [`What the server asked its data source meanwhile:\n${options.roundTrips.describe() || 'nothing'}`]
        ].join('\n'), { cause: error });
    }
    finally {
        clearInterval(heartbeat);
        unsubscribe(REQUEST_START_CHANNEL, onRequestStart);
        unsubscribe(RESPONSE_FINISH_CHANNEL, onResponseFinish);
    }
}

function isHttpServerMessage(message: unknown): message is HttpServerMessage {
    return typeof message === 'object'
        && message != undefined
        && 'request' in message
        && message.request instanceof IncomingMessage
        && 'response' in message
        && message.response instanceof ServerResponse;
}

function resolveServerState(received: ServerResponse | undefined, finished: boolean): string {
    if (received == undefined) {
        return 'The server never received it.';
    }
    if (finished) {
        return `The server finished its response with ${received.statusCode}, which never arrived.`;
    }
    return received.headersSent
        ? `The server sent the status ${received.statusCode}, and never finished the body.`
        : 'The server received it, and has not begun its response.';
}
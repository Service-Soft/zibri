import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { IncomingMessage, ServerResponse } from 'node:http';
import type { Profiler } from 'node:inspector';
import { Session } from 'node:inspector/promises';

import { afterAll } from '@jest/globals';
import { RoundTripCounter } from 'zibri-testing';

/**
 * How often the event loop is looked at while a request runs, which is how finely a stall is measured.
 */
const HEARTBEAT_IN_MS: number = 10;

/**
 * How often the main thread is sampled while a request runs, in microseconds.
 */
const PROFILE_SAMPLING_IN_US: number = 1000;

/**
 * How many frames the time of the main thread is listed by.
 */
const HOT_FRAMES: number = 8;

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
    const session: Session = await resolveProfiler();
    const startedAt: number = performance.now();
    try {
        // the signal also ends reading the body, which is where a response that never finishes waits
        return await fetch(url, { ...init, signal: AbortSignal.timeout(options.timeoutInMs) });
    }
    catch (error) {
        // by its name: the DOMException of the timeout comes from node's own realm, which is no Error of a test's
        if (typeof error !== 'object' || error == undefined || !('name' in error) || error.name !== 'TimeoutError') {
            throw error;
        }
        // taken before the profile ends, so that what it lists never reaches back before the request
        const stoppedAt: number = performance.now();
        const profile: Profiler.Profile = await stopProfiler(session);
        // by how long ago the request started, which needs nothing of the clock the profile is timed by
        const since: number = profile.endTime - ((stoppedAt - startedAt) * 1000);
        const diagnosis: string = [
            `${method} ${pathname} was not answered within ${options.timeoutInMs} ms.`,
            resolveServerState(received, finished),
            // with the gap since the last beat, which is the stall still going on as the timeout fired
            `The event loop was blocked for at most ${Math.round(Math.max(longestGapInMs, performance.now() - lastBeatAt))} ms meanwhile.`,
            ...options.roundTrips == undefined
                ? []
                : [`What the server asked its data source meanwhile:\n${options.roundTrips.describe() || 'nothing'}`],
            `What the main thread spent its time on meanwhile:\n${describeHotFrames(profile, since)}`
        ].join('\n');
        // only once all of it is measured, since starting a profile blocks the main thread itself
        // eslint-disable-next-line angular/no-experimental
        await session.post('Profiler.start');
        throw new Error(diagnosis, { cause: error });
    }
    finally {
        clearInterval(heartbeat);
        unsubscribe(REQUEST_START_CHANNEL, onRequestStart);
        unsubscribe(RESPONSE_FINISH_CHANNEL, onResponseFinish);
    }
}

// the inspector has answered `post` since node 8, which @types/node still marks experimental, in either of its forms

/**
 * The session the main thread is sampled in, from a thread of V8's own, which sees a stall from inside: the code that
 * blocked it, or the collector. Started by the first request of a test file and kept running until the file ends,
 * because starting a profile logs every function compiled so far, which takes longer than most requests.
 */
let profiler: Promise<Session> | undefined;

afterAll(async () => {
    // ends the profile with the session
    (await profiler)?.disconnect();
    profiler = undefined;
});

/**
 * Resolves the session the main thread is sampled in, starting it for the first request of a test file.
 * @returns The session, sampling.
 */
async function resolveProfiler(): Promise<Session> {
    profiler ??= startProfiler();
    return await profiler;
}

/**
 * Starts sampling the main thread.
 * @returns The session of the inspector it samples in.
 */
async function startProfiler(): Promise<Session> {
    const session: Session = new Session();
    session.connect();
    // eslint-disable-next-line angular/no-experimental
    await session.post('Profiler.enable');
    // eslint-disable-next-line angular/no-experimental
    await session.post('Profiler.setSamplingInterval', { interval: PROFILE_SAMPLING_IN_US });
    // eslint-disable-next-line angular/no-experimental
    await session.post('Profiler.start');
    return session;
}

/**
 * Stops sampling the main thread.
 * @param session - The session of the inspector it samples in.
 * @returns The profile so far.
 */
async function stopProfiler(session: Session): Promise<Profiler.Profile> {
    // eslint-disable-next-line angular/no-experimental
    const { profile } = await session.post('Profiler.stop');
    return profile;
}

/**
 * A frame of a profile, and how many samples found the main thread in it.
 */
type CountedFrame = {
    hits: number,
    /**
     * The first node of the frame, whose callers are listed for the frame.
     */
    node: Profiler.ProfileNode
};

/**
 * Lists the frames the main thread spent the most time in, by the time spent in each itself: the collector among them
 * as `(garbage collector)`, and with the callers of the one it spent the most in.
 * @param profile - The profile of the main thread.
 * @param since - When to list them from, in the microseconds the profile is timed in.
 * @returns The list, one frame per line.
 */
function describeHotFrames(profile: Profiler.Profile, since: number): string {
    const hitsByNode: Map<number, number> = new Map();
    let sampledAt: number = profile.startTime;
    let samples: number = 0;
    for (const [index, node] of (profile.samples ?? []).entries()) {
        sampledAt += profile.timeDeltas?.[index] ?? 0;
        if (sampledAt >= since) {
            hitsByNode.set(node, (hitsByNode.get(node) ?? 0) + 1);
            samples++;
        }
    }
    if (!samples) {
        return 'nothing sampled';
    }
    const msPerSample: number = (profile.endTime - Math.max(since, profile.startTime)) / samples / 1000;
    const parents: Map<number, Profiler.ProfileNode> = new Map(
        profile.nodes.flatMap(node => (node.children ?? []).map((child): [number, Profiler.ProfileNode] => [child, node]))
    );
    const byFrame: Map<string, CountedFrame> = new Map();
    for (const node of profile.nodes) {
        const frame: string = describeFrame(node);
        const counted: CountedFrame = byFrame.get(frame) ?? { hits: 0, node };
        counted.hits += hitsByNode.get(node.id) ?? 0;
        byFrame.set(frame, counted);
    }
    const hottest: [string, CountedFrame][] = [...byFrame.entries()]
        .filter(([, counted]) => counted.hits > 0)
        .sort(([, a], [, b]) => b.hits - a.hits)
        .slice(0, HOT_FRAMES);
    const lines: string[] = hottest.map(([frame, counted]) => `${Math.round(counted.hits * msPerSample)} ms ${frame}`);
    const [first] = hottest;
    const callers: string[] = first == undefined
        ? []
        : findCallers(first[1].node, parents)
            .slice(0, HOT_FRAMES)
            .map(describeFrame);
    return [...lines, `the first called from: ${callers.join(' < ') || 'nothing'}`].join('\n');
}

/**
 * Finds the frames a frame of a profile was called from.
 * @param node - The frame.
 * @param parents - The frame each frame was called from, by the id of the frame.
 * @returns The callers, the nearest first.
 */
function findCallers(node: Profiler.ProfileNode, parents: Map<number, Profiler.ProfileNode>): Profiler.ProfileNode[] {
    const callers: Profiler.ProfileNode[] = [];
    let caller: Profiler.ProfileNode | undefined = parents.get(node.id);
    while (caller != undefined) {
        callers.push(caller);
        caller = parents.get(caller.id);
    }
    return callers;
}

function describeFrame(node: Profiler.ProfileNode): string {
    // eslint-disable-next-line unicorn/prefer-default-parameters
    const { functionName, url, lineNumber } = node.callFrame;
    const file: string = url.includes('/src/') ? url.slice(url.lastIndexOf('/src/') + 1) : url.slice(url.lastIndexOf('/') + 1);
    return file ? `${functionName || '(anonymous)'} ${file}:${lineNumber + 1}` : functionName || '(anonymous)';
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
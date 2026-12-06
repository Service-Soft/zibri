import { once } from 'node:events';
import { Server } from 'node:http';
import { connect, Socket } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { defineProvider, DiProvider } from '../di/models/di-provider.model';
import { Property } from '../entity/decorators/property.decorator';
import { Body } from '../routing/decorators/body.decorator';
import { Controller } from '../routing/decorators/controller.decorator';
import { Get } from '../routing/decorators/get.decorator';
import { Post } from '../routing/decorators/post.decorator';
import { HttpServerLimits } from './http-server-limits.model';
import { HttpStatus } from './http-status.enum';

class LimitsNote {
    @Property.string({ maxLength: 10_000 })
    text!: string;
}

@Controller('/limits')
class LimitsController {
    @Get('/')
    read(): { ok: boolean } {
        return { ok: true };
    }

    @Post('/notes')
    write(@Body(LimitsNote) note: LimitsNote): { length: number } {
        return { length: note.text.length };
    }

    @Post('/long-notes')
    writeLong(@Body(LimitsNote, { maxSize: '10kb' }) note: LimitsNote): { length: number } {
        return { length: note.text.length };
    }
}

const dataSourceClass: ReturnType<typeof createInMemoryDataSource> = createInMemoryDataSource({
    entities: defaultTestServerEntities,
    repositories: defaultTestServerRepositories
});

/**
 * Limits small enough to reach with a handful of headers.
 */
const ownLimits: HttpServerLimits = {
    requestTimeoutInMs: 60000,
    headersTimeoutInMs: 15000,
    keepAliveTimeoutInMs: 5000,
    handlerTimeoutInMs: 30000,
    maxHeaderCount: 10,
    maxHeaderSizeInBytes: 2048,
    maxBodySizes: { json: '1kb', xml: '1kb', formUrlEncoded: '1kb', formData: '1kb', stream: '1kb' }
};

/**
 * Posts a note of the given length.
 * @param url - Where to post it.
 * @param length - How many characters its text has.
 * @returns The status it was answered with.
 */
async function resolveNoteStatus(url: string, length: number): Promise<number> {
    const res: Response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'x'.repeat(length) })
    });
    await res.arrayBuffer();
    return res.status;
}

/**
 * The header lines of a request: the host, a connection closed after the answer, and fillers up to
 * the count.
 * @param count - How many headers the request carries, the host and the connection included.
 * @param valueLength - How long the value of each filler is.
 * @returns The header lines.
 */
function headersOf(count: number, valueLength: number = 1): string[] {
    const fillers: string[] = Array.from({ length: count - 2 }, (_, i) => `X-Filler-${i}: ${'v'.repeat(valueLength)}`);
    return ['Host: 127.0.0.1', 'Connection: close', ...fillers];
}

/**
 * Sends a request with exactly the given header lines, which a client library would add to.
 * @param baseUrl - Where the application listens.
 * @param headers - The header lines.
 * @returns The status the request was answered with.
 */
async function resolveStatus(baseUrl: string, headers: string[]): Promise<number> {
    const socket: Socket = connect(Number(new URL(baseUrl).port), '127.0.0.1');
    await once(socket, 'connect');
    let response: string = '';
    socket.on('data', (chunk: Buffer) => {
        response += chunk.toString('utf8');
    });
    const closed: Promise<unknown[]> = once(socket, 'close');
    socket.write(`GET /limits HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
    await closed;
    return Number(response.split(' ')[1]);
}

describe('the headers a request may carry, by default', () => {
    let server: StartedTestServer | undefined;
    let baseUrl: string;

    beforeAll(async () => {
        server = await startTestServer({ controllers: [LimitsController], dataSources: [dataSourceClass] });
        baseUrl = await server.start();
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('serves a request with a hundred headers', async () => {
        expect(await resolveStatus(baseUrl, headersOf(100))).toBe(HttpStatus.OK);
    });

    it('refuses a request with more than a hundred headers with 431, rather than dropping the rest', async () => {
        expect(await resolveStatus(baseUrl, headersOf(101))).toBe(HttpStatus.REQUEST_HEADER_FIELDS_TOO_LARGE);
    });

    // five seconds, below the idle timeout of every proxy in
    // front of an application, which then reused a connection the server had just closed
    it('keeps an idle connection open longer than nginx keeps one to it', () => {
        const httpServer: Server | undefined = server?.['app'].server;

        expect(httpServer?.keepAliveTimeout).toBe(75_000);
    });

    // node defaults these to 300000 and 60000, so a check of `> 0` would pass without the framework
    // touching either: below them is what bounds a client holding a socket open with a byte every
    // few seconds. The headers have to run out first, or the narrower of the two never fires
    it('narrows how long a request and its headers may take to arrive', () => {
        const httpServer: Server | undefined = server?.['app'].server;

        expect(httpServer?.requestTimeout).toBeGreaterThan(0);
        expect(httpServer?.requestTimeout).toBeLessThan(300_000);
        expect(httpServer?.headersTimeout).toBeLessThan(60_000);
        expect(httpServer?.headersTimeout).toBeLessThanOrEqual(httpServer?.requestTimeout ?? 0);
    });
});

describe('the headers a request may carry, as the application limits them', () => {
    let server: StartedTestServer | undefined;
    let baseUrl: string;

    beforeAll(async () => {
        const providers: DiProvider<unknown>[] = [
            ...defaultTestServerProviders,
            defineProvider({ token: ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS, useValue: ownLimits })
        ];
        server = await startTestServer({ controllers: [LimitsController], dataSources: [dataSourceClass], providers });
        baseUrl = await server.start();
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('serves a request with as many headers as the limit allows', async () => {
        expect(await resolveStatus(baseUrl, headersOf(10))).toBe(HttpStatus.OK);
    });

    it('refuses a request with one header more with 431', async () => {
        expect(await resolveStatus(baseUrl, headersOf(11))).toBe(HttpStatus.REQUEST_HEADER_FIELDS_TOO_LARGE);
    });

    it('serves headers inside the size it allows, and refuses larger ones with 431', async () => {
        expect(await resolveStatus(baseUrl, headersOf(4, 100))).toBe(HttpStatus.OK);
        expect(await resolveStatus(baseUrl, headersOf(4, 1000))).toBe(HttpStatus.REQUEST_HEADER_FIELDS_TOO_LARGE);
    });

    it('refuses a body over its size with 413 on a route that names none, and lets a route name a larger one', async () => {
        expect(await resolveNoteStatus(`${baseUrl}/limits/notes`, 500)).toBe(HttpStatus.OK);
        expect(await resolveNoteStatus(`${baseUrl}/limits/notes`, 2000)).toBe(HttpStatus.CONTENT_TOO_LARGE);
        expect(await resolveNoteStatus(`${baseUrl}/limits/long-notes`, 2000)).toBe(HttpStatus.OK);
    });
});

describe('the limits an application changes through the input, the rest at their defaults', () => {
    let server: StartedTestServer | undefined;
    let baseUrl: string;

    beforeAll(async () => {
        const providers: DiProvider<unknown>[] = [
            ...defaultTestServerProviders,
            defineProvider({
                token: ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS_INPUT,
                useValue: { maxHeaderCount: 10, maxBodySizes: { json: '1kb' } }
            })
        ];
        server = await startTestServer({ controllers: [LimitsController], dataSources: [dataSourceClass], providers });
        baseUrl = await server.start();
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('takes the limits it names', async () => {
        expect(await resolveStatus(baseUrl, headersOf(10))).toBe(HttpStatus.OK);
        expect(await resolveStatus(baseUrl, headersOf(11))).toBe(HttpStatus.REQUEST_HEADER_FIELDS_TOO_LARGE);
        expect(await resolveNoteStatus(`${baseUrl}/limits/notes`, 2000)).toBe(HttpStatus.CONTENT_TOO_LARGE);
    });

    it('keeps every limit it leaves out at its default, the body sizes each on their own', () => {
        const limits: HttpServerLimits = inject(ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS);

        expect(limits).toStrictEqual({
            requestTimeoutInMs: 60_000,
            headersTimeoutInMs: 15_000,
            keepAliveTimeoutInMs: 75_000,
            handlerTimeoutInMs: 30_000,
            maxHeaderCount: 10,
            maxHeaderSizeInBytes: 16 * 1024,
            maxBodySizes: { json: '1kb', xml: '100kb', formUrlEncoded: '100kb', formData: '100kb', stream: '10mb' }
        });
    });
});

describe('the header limits an application may give', () => {
    it('refuses to start with a header count or size that is not a whole number of at least one', async () => {
        for (const limits of [{ ...ownLimits, maxHeaderCount: 0 }, { ...ownLimits, maxHeaderSizeInBytes: 1.5 }]) {
            const providers: DiProvider<unknown>[] = [
                ...defaultTestServerProviders,
                defineProvider({ token: ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS, useValue: limits })
            ];
            await expect(startTestServer({ controllers: [LimitsController], dataSources: [dataSourceClass], providers }))
                .rejects.toThrow(/has to be a whole number of at least 1/);
        }
    }, TestTimeouts.inMemory.start);
});
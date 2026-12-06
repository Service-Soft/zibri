import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { setTimeout as wait } from 'node:timers/promises';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import express from 'express';
import NodeFormData from 'form-data';
import { Agent } from 'undici';

import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { DiContainer } from '../di/di-container';
import { initDiContainer } from '../di/init-di-container.function';
import { inject } from '../di/inject.function';
import { defineProvider } from '../di/models/di-provider.model';
import { register } from '../di/register.function';
import { Property } from '../entity/decorators/property.decorator';
import { ContentTooLargeError } from '../error-handling/errors/content-too-large.error';
import { GlobalRegistry } from '../global/global-registry';
import { HttpMethod } from '../http/http-method.enum';
import { KnownHeader } from '../http/known-header.enum';
import { MimeType } from '../http/mime-type.enum';
import { FormDataBodyParser } from '../parsing/form-data/form-data.body-parser';
import { FormData } from '../parsing/form-data/form-data.model';
import { JsonBodyParser } from '../parsing/json/json.body-parser';
import { Parser } from '../parsing/parser';
import { StreamBodyParser } from '../parsing/stream/stream.body-parser';
import { JsonUtilities } from '../utilities/json.utilities';
import { Ms } from '../utilities/ms';
import { CircuitOpenError } from './circuit-open.error';
import { HttpClientBufferedBody } from './http-client-buffered-body.model';
import { HttpClientDispatcher, HttpClientOptionsInput } from './http-client-options.model';
import { HttpClientResponse } from './http-client-response.model';
import { HttpClientError } from './http-client.error';
import { HttpClientInterface } from './http-client.interface';

class Item {
    @Property.string()
    name!: string;

    @Property.number()
    value!: number;
}

class FormDataItem {
    @Property.file({ allowedMimeTypes: [MimeType.JSON] })
    file!: File;

    @Property.array({ items: { type: 'file', allowedMimeTypes: 'all' }, totalMaxSize: '5mb' })
    files!: File[];
}

/**
 * What the server received: the content type and the body as text.
 */
class Echo {
    @Property.string()
    contentType!: string;

    @Property.string()
    body!: string;
}

const LARGE_ERROR_SIZE: number = 64 * 1024 * 1024;
const LARGE_ERROR_CHUNK_SIZE: number = 64 * 1024;
/**
 * How much of the large error body the server managed to send during the last request for it.
 */
let largeErrorBytesSent: number = 0;

// one application per file, not per describe - markAppAsCreated refuses a second one. The errors the
// client builds for a refused body carry translated messages, which an application that is not at
// least created refuses to build
beforeAll(() => {
    GlobalRegistry.markAppAsCreated();
});

describe('post', () => {
    let server: Server;
    let baseUrl: string;
    let http: HttpClientInterface;

    beforeAll(async () => {
        initDiContainer();
        // create mock api
        const app: express.Express = express();
        app.post('/valid', (_req, res) => {
            res.json({ name: 'ok', value: 42 });
        });
        app.post('/invalid', (_req, res) => {
            res.json({ name: 'broken', value: 'not-a-number' });
        });
        app.post('/form-data/valid', (_req, res) => {
            const form: NodeFormData = new NodeFormData();
            form.append('file', JsonUtilities.stringify({ hello: 'world' }), {
                filename: 'payload.json',
                contentType: MimeType.JSON
            });
            form.append('files', JsonUtilities.stringify({ hello: 'world2' }), {
                filename: 'files.json',
                contentType: MimeType.JSON
            });
            form.append('files', JsonUtilities.stringify({ hello: 'world3' }), {
                filename: 'files.json',
                contentType: MimeType.JSON
            });
            const headers: NodeFormData.Headers = form.getHeaders();
            res.setHeader(KnownHeader.CONTENT_TYPE, headers['content-type'] as string);
            form.pipe(res);
        });
        app.post('/form-data/invalid', (_req, res) => {
            const form: NodeFormData = new NodeFormData();
            form.append('file', JsonUtilities.stringify({ hello: 'world' }), {
                filename: 'payload.json',
                contentType: MimeType.JSON
            });
            const headers: NodeFormData.Headers = form.getHeaders();
            res.setHeader(KnownHeader.CONTENT_TYPE, headers['content-type'] as string);
            form.pipe(res);
        });
        app.post('/echo', express.text({ type: '*/*' }), (req, res) => {
            const body: unknown = req.body;
            res.json({ contentType: req.headers[KnownHeader.CONTENT_TYPE.toLowerCase()], body });
        });
        server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        const parser: Parser = inject(ZIBRI_DI_TOKENS.PARSER) as Parser;
        parser['bodyParsers'].push(inject(JsonBodyParser), inject(FormDataBodyParser), inject(StreamBodyParser));
        http = inject(ZIBRI_DI_TOKENS.HTTP_CLIENT);
    });

    it('sends the FormData of the platform as a multipart body', async () => {
        const form: globalThis.FormData = new globalThis.FormData();
        form.append('greeting', 'hello');
        form.append('file', new File(['{"hello":"world"}'], 'payload.json', { type: MimeType.JSON }));

        const res: HttpClientResponse<Echo> = await http.post(`${baseUrl}/echo`, form, { responseBody: Echo });

        expect(res.body.contentType).toMatch(/^multipart\/form-data; boundary=/);
        expect(res.body.body).toContain('name="greeting"\r\n\r\nhello\r\n');
        expect(res.body.body).toContain(`name="file"; filename="payload.json"\r\nContent-Type: ${MimeType.JSON}\r\n\r\n{"hello":"world"}\r\n`);
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    });

    it('valid response should pass validation', async () => {
        const res: HttpClientResponse<Item> = await http.post(`${baseUrl}/valid`, undefined, { responseBody: Item });
        expect(res).toBeDefined();
        expect(res.body.name).toBe('ok');
        expect(res.body.value).toBe(42);
    });

    it('invalid response should trigger validation error', async () => {
        await expect(http.post(`${baseUrl}/invalid`, undefined, { responseBody: Item })).rejects.toThrow();
    });

    it('valid form data response should pass validation', async () => {
        const res: HttpClientResponse<FormData<FormDataItem>> = await http.post(
            `${baseUrl}/form-data/valid`,
            undefined,
            {
                responseBody: {
                    modelClass: FormDataItem,
                    type: MimeType.FORM_DATA
                }
            }
        );
        expect(res).toBeDefined();
        expect(res.body.value.file.size).toBe(17);
        expect(res.body.value.files.length).toBe(2);
    });

    it('invalid form data response should trigger validation error', async () => {
        await expect(http.post(`${baseUrl}/form-data/invalid`, undefined, { responseBody: { modelClass: FormDataItem, type: MimeType.FORM_DATA } })).rejects.toThrow();
    });
});

describe('get / put / patch / delete / headers / query params / error handling', () => {
    let server: Server;
    let baseUrl: string;
    let http: HttpClientInterface;

    beforeAll(async () => {
        initDiContainer();
        const app: express.Express = express();
        app.use(express.json());

        app.get('/valid', (_req, res) => {
            res.json({ name: 'ok', value: 42 });
        });
        app.put('/echo', (req, res) => {
            // eslint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
            res.json({ name: req.body.name, value: req.body.value });
        });
        app.patch('/echo', (req, res) => {
            // eslint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-member-access
            res.json({ name: req.body.name, value: req.body.value });
        });
        app.delete('/valid', (_req, res) => {
            res.json({ name: 'deleted', value: 0 });
        });
        app.get('/query-echo', (req, res) => {
            // eslint-disable-next-line typescript/no-base-to-string
            res.json({ name: String(req.query['search'] ?? ''), value: Number(req.query['limit'] ?? 0) });
        });
        app.get('/headers-echo', (req, res) => {
            res.setHeader('x-response-token', `echo:${req.headers['x-request-token'] as string}`);
            res.json({ name: 'ok', value: 1 });
        });
        app.options('/valid', (_req, res) => {
            res.setHeader(KnownHeader.ALLOW, 'GET, DELETE, OPTIONS');
            res.status(204).end();
        });
        app.get('/error/json', (_req, res) => {
            res.status(500).json({ code: 'boom' });
        });
        app.get('/error/plain-text', (_req, res) => {
            res.status(500).type('text/plain')
                .send('something went wrong');
        });
        app.get('/error/long', (_req, res) => {
            res.status(500).type('text/plain')
                .send('y'.repeat(2000));
        });
        app.post('/no-content', (_req, res) => {
            res.status(204).end();
        });
        // what an object store answers for an object stored without a type
        app.get('/stream/labelled', (_req, res) => {
            res.type('binary/octet-stream').send(Buffer.from('raw bytes'));
        });
        // a proxy answering a failure with a file: streamed, so what the client let through is countable
        app.get('/error/large', (_req, res) => {
            res.status(502).type('text/plain');
            largeErrorBytesSent = 0;
            const chunk: Buffer = Buffer.alloc(LARGE_ERROR_CHUNK_SIZE, 'x');
            const writeMore: () => void = (): void => {
                while (largeErrorBytesSent < LARGE_ERROR_SIZE && !res.destroyed) {
                    largeErrorBytesSent += chunk.length;
                    if (!res.write(chunk)) {
                        res.once('drain', writeMore);
                        return;
                    }
                }
                res.end();
            };
            writeMore();
        });

        server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        // Shares the DiContainer singleton with the "post" describe above, so the Parser instance (and
        // its registered body parsers) is already set up — registering them again would duplicate them.
        const parser: Parser = inject(ZIBRI_DI_TOKENS.PARSER) as Parser;
        if (!parser['bodyParsers'].length) {
            parser['bodyParsers'].push(inject(JsonBodyParser), inject(FormDataBodyParser), inject(StreamBodyParser));
        }
        http = inject(ZIBRI_DI_TOKENS.HTTP_CLIENT);
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    });

    it('get() sends a GET request and validates the response', async () => {
        const res: HttpClientResponse<Item> = await http.get(`${baseUrl}/valid`, { responseBody: Item });
        expect(res.body.name).toBe('ok');
        expect(res.body.value).toBe(42);
    });

    it('get() without a responseBody returns the raw response without a parsed body', async () => {
        const res: HttpClientResponse = await http.get(`${baseUrl}/valid`);
        expect(res.status).toBe(200);
        expect(res.body).toBeUndefined();
        expect(res.rawBody).toEqual({ name: 'ok', value: 42 });
    });

    it('put() sends the body via PUT and validates the response', async () => {
        const res: HttpClientResponse<Item> = await http.put(`${baseUrl}/echo`, { name: 'put-item', value: 1 }, { responseBody: Item });
        expect(res.body.name).toBe('put-item');
        expect(res.body.value).toBe(1);
    });

    it('patch() sends the body via PATCH and validates the response', async () => {
        const res: HttpClientResponse<Item> = await http.patch(`${baseUrl}/echo`, { name: 'patch-item', value: 2 }, { responseBody: Item });
        expect(res.body.name).toBe('patch-item');
        expect(res.body.value).toBe(2);
    });

    it('delete() sends a DELETE request and validates the response', async () => {
        const res: HttpClientResponse<Item> = await http.delete(`${baseUrl}/valid`, { responseBody: Item });
        expect(res.body.name).toBe('deleted');
        expect(res.body.value).toBe(0);
    });

    it('does not throw when a successful response has an empty body (eg. 204 No Content)', async () => {
        const res: HttpClientResponse = await http.post(`${baseUrl}/no-content`, {});
        expect(res.status).toBe(204);
        expect(res.rawBody).toBeUndefined();
    });

    it('hands over a response declared as a stream whatever type the service names for it', async () => {
        const res: HttpClientResponse<Readable> = await http.get(`${baseUrl}/stream/labelled`, {
            responseBody: { type: MimeType.OCTET_STREAM }
        });
        expect(await text(res.body)).toBe('raw bytes');
    });

    it('forwards options.query as a query string, dropping undefined values', async () => {
        const res: HttpClientResponse<Item> = await http.get(`${baseUrl}/query-echo`, {
            query: { search: 'abc', limit: 5, unused: undefined },
            responseBody: Item
        });
        expect(res.body.name).toBe('abc');
        expect(res.body.value).toBe(5);
    });

    it('sends request headers and validates parsed response headers', async () => {
        const res: HttpClientResponse<Item, { 'x-response-token': string }> = await http.get(`${baseUrl}/headers-echo`, {
            headers: { 'x-request-token': 'my-token' },
            responseBody: Item,
            responseHeaders: { 'x-response-token': { type: 'string' } }
        });
        expect(res.headers['x-response-token']).toBe('echo:my-token');
    });

    it('parses and validates the declared response headers without a declared body', async () => {
        const res: HttpClientResponse<undefined, { [KnownHeader.CONTENT_LENGTH]: number }> = await http.get(`${baseUrl}/headers-echo`, {
            responseHeaders: { [KnownHeader.CONTENT_LENGTH]: { type: 'number' } }
        });
        expect(res.headers[KnownHeader.CONTENT_LENGTH]).toBe(23);

        await expect(http.get(`${baseUrl}/headers-echo`, { responseHeaders: { 'x-response-token': { type: 'number' } } }))
            .rejects.toThrow('Could not validate response header "x-response-token"');
    });

    it('head() sends a HEAD request and hands back the headers without a body', async () => {
        const res: HttpClientResponse<undefined, { 'x-response-token': string }> = await http.head(`${baseUrl}/headers-echo`, {
            headers: { 'x-request-token': 'my-token' },
            responseHeaders: { 'x-response-token': { type: 'string' } }
        });
        expect(res.status).toBe(200);
        expect(res.headers['x-response-token']).toBe('echo:my-token');
        expect(res.rawBody).toBeUndefined();
    });

    it('options() sends an OPTIONS request', async () => {
        const res: HttpClientResponse = await http.options(`${baseUrl}/valid`);
        expect(res.status).toBe(204);
        expect(res.headers[KnownHeader.ALLOW]).toBe('GET, DELETE, OPTIONS');
    });

    it('refuses a TRACE request, which fetch cannot send', async () => {
        await expect(http.request(HttpMethod.TRACE, `${baseUrl}/valid`, undefined, undefined)).rejects.toThrow('TRACE');
    });

    it('throws a HttpClientError with the parsed JSON body when the response is an error with a JSON body', async () => {
        await expect(http.get(`${baseUrl}/error/json`)).rejects.toMatchObject({
            responseData: { body: { code: 'boom' }, status: 500 }
        });
    });

    it('throws a HttpClientError with the raw text body when the error response body is not JSON', async () => {
        await expect(http.get(`${baseUrl}/error/plain-text`)).rejects.toMatchObject({
            responseData: { body: 'something went wrong', status: 500 }
        });
    });

    // the message is all a log line or a test report shows, and the body is where an upstream says why
    it('quotes the body of a failed response in the message', async () => {
        await expect(http.get(`${baseUrl}/error/json`)).rejects.toThrow(`GET ${baseUrl}/error/json failed with 500 Internal Server Error:\n{"code":"boom"}`);
    });

    it('quotes only the start of a long body in the message, and keeps the whole body', async () => {
        const error: unknown = await http.get(`${baseUrl}/error/long`).catch((error_: unknown) => error_);

        expect(error).toBeInstanceOf(HttpClientError);
        expect(error).toMatchObject({
            message: `Request GET ${baseUrl}/error/long failed with 500 Internal Server Error:\n${'y'.repeat(500)}…`,
            responseData: { body: 'y'.repeat(2000) }
        });
    });

    it('stops reading the body of a failed response at the limit, and still names the status', async () => {
        const error: unknown = await clientWith({ defaultMaxResponseSize: '1mb' }).get(`${baseUrl}/error/large`)
            .catch((error_: unknown) => error_);

        expect(error).toBeInstanceOf(HttpClientError);
        expect(error).toMatchObject({ responseData: { status: 502, body: undefined } });
        // the transfer was stopped, not read to the end and thrown away
        expect(largeErrorBytesSent).toBeLessThan(LARGE_ERROR_SIZE);
    });

    it('throws a HttpClientError with requestData populated when no response can be received', async () => {
        // Port 1 is a privileged port with nothing listening, so the connection is refused immediately.
        const unreachableUrl: string = 'http://127.0.0.1:1/unreachable';

        await expect(http.get(unreachableUrl)).rejects.toBeInstanceOf(HttpClientError);
        await expect(http.get(unreachableUrl)).rejects.toMatchObject({
            responseData: undefined,
            requestData: {
                method: HttpMethod.GET,
                url: unreachableUrl,
                body: undefined,
                headers: {}
            }
        });
    });
});

/**
 * The http client, with the given options over the defaults.
 * @param options - What the application configures.
 * @returns The client.
 */
function clientWith(options: HttpClientOptionsInput): HttpClientInterface {
    DiContainer.reset();
    initDiContainer();
    register(defineProvider({ token: ZIBRI_DI_TOKENS.HTTP_CLIENT_OPTIONS_INPUT, useValue: options }));
    return inject(ZIBRI_DI_TOKENS.HTTP_CLIENT);
}

describe('a declared response body without a size of its own', () => {
    let server: Server;
    let baseUrl: string;

    beforeAll(async () => {
        const app: express.Express = express();
        app.get('/large-item', (_req, res) => {
            res.json({ name: 'x'.repeat(2048), value: 1 });
        });
        server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    });

    it('may weigh what the application allows its kind, unless the request names a size', async () => {
        const http: HttpClientInterface = clientWith({
            maxBodySizes: { json: '1kb', xml: '1kb', formUrlEncoded: '1kb', formData: '1kb', stream: '1kb' }
        });
        const parser: Parser = inject(ZIBRI_DI_TOKENS.PARSER) as Parser;
        parser['bodyParsers'].push(inject(JsonBodyParser));

        await expect(http.get(`${baseUrl}/large-item`, { responseBody: Item })).rejects.toMatchObject({ cause: expect.any(ContentTooLargeError) });
        const res: HttpClientResponse<Item> = await http.get(`${baseUrl}/large-item`, { responseBody: { type: MimeType.JSON, modelClass: Item, maxSize: '4kb' } });
        expect(res.body.name).toHaveLength(2048);
    });
});

describe('fetchForLibrary', () => {
    let server: Server;
    let baseUrl: string;

    beforeAll(async () => {
        const app: express.Express = express();
        app.use(express.urlencoded({ extended: false }));
        app.post('/token', (req, res) => {
            res.json({
                method: req.method,
                authorization: req.headers.authorization,
                // eslint-disable-next-line typescript/no-unsafe-assignment
                body: req.body
            });
        });
        app.post('/refused', (_req, res) => {
            res.status(400).json({ error: 'invalid_grant' });
        });
        app.get('/no-content', (_req, res) => {
            res.status(204).end();
        });
        app.get('/large', (_req, res) => {
            res.type('text/plain').send('x'.repeat(2048));
        });
        server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    });

    it('sends the method, headers and body it is given', async () => {
        const res: Response = await clientWith({}).fetchForLibrary(`${baseUrl}/token`, {
            method: 'POST',
            headers: { authorization: 'Basic abc', 'content-type': MimeType.FORM_URL_ENCODED },
            body: new URLSearchParams({ grant_type: 'authorization_code', code: 'the-code' })
        });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            method: 'POST',
            authorization: 'Basic abc',
            body: { grant_type: 'authorization_code', code: 'the-code' }
        });
    });

    it('hands back a status that is not ok as a response, with its body', async () => {
        const res: Response = await clientWith({}).fetchForLibrary(`${baseUrl}/refused`, { method: 'POST' });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'invalid_grant' });
    });

    it('hands back a response without a body', async () => {
        const res: Response = await clientWith({}).fetchForLibrary(`${baseUrl}/no-content`, {});

        expect(res.status).toBe(204);
        expect(await res.text()).toBe('');
    });

    it('refuses a body larger than the application allows', async () => {
        const refused: Promise<Response> = clientWith({ defaultMaxResponseSize: '1kb' }).fetchForLibrary(`${baseUrl}/large`, {});

        await expect(refused).rejects.toThrow('Could not read the response body');
        // for being too large, which is what the error carries as its cause
        await expect(refused).rejects.toMatchObject({ cause: expect.any(ContentTooLargeError) });
    });

    it('reads a body larger than the application allows when the call allows it', async () => {
        const res: Response = await clientWith({ defaultMaxResponseSize: '1kb' })
            .fetchForLibrary(`${baseUrl}/large`, {}, { maxResponseSize: '4kb' });

        expect(await res.text()).toHaveLength(2048);
    });

    it('goes out through the dispatcher the application configured', async () => {
        const http: HttpClientInterface = clientWith({
            dispatcher: {
                dispatch: () => {
                    throw new Error('refused by the corporate proxy');
                }
            }
        });

        const error: unknown = await http.fetchForLibrary(`${baseUrl}/no-content`, {}).catch((error_: unknown) => error_);

        // fetch hangs the reason off `cause`, and instanceof does not work across jest's realms
        expect(error).toMatchObject({ cause: { message: 'refused by the corporate proxy' } });
    });
});
describe('idempotency keys', () => {
    let server: Server;
    let baseUrl: string;
    /**
     * The headers of every request the server was sent, in order.
     */
    const received: Record<string, string | string[] | undefined>[] = [];

    beforeAll(async () => {
        const app: express.Express = express();
        // the answer to the first request is lost after it arrived, the way a dropped connection
        // loses it: the server did the work, and the client cannot tell that from a request that
        // never landed
        app.post('/lost-once', (req, res) => {
            received.push(req.headers);
            if (received.length === 1) {
                req.socket.destroy();
                return;
            }
            res.json({});
        });
        server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    });

    beforeEach(() => {
        received.length = 0;
    });

    it('repeats a POST whose answer was lost when it carries a key, with the same key on every attempt', async () => {
        const res: HttpClientResponse = await clientWith({}).post(`${baseUrl}/lost-once`, {}, { attempts: 2, idempotencyKey: true });

        expect(res.status).toBe(200);
        expect(received).toHaveLength(2);
        const key: unknown = received[0]?.[KnownHeader.IDEMPOTENCY_KEY];
        expect(typeof key).toBe('string');
        expect(received[1]?.[KnownHeader.IDEMPOTENCY_KEY]).toBe(key);
    });

    it('does not repeat a POST whose answer was lost without a key, and says it may have been sent', async () => {
        await expect(clientWith({}).post(`${baseUrl}/lost-once`, {}, { attempts: 2 }))
            .rejects.toMatchObject({ name: 'HttpClientError', mayHaveBeenSent: true });
        expect(received).toHaveLength(1);
    });

    it('sends a given key, under the header a provider names', async () => {
        await clientWith({}).post(`${baseUrl}/lost-once`, {}, { attempts: 2, idempotencyKey: 'order-1' });
        expect(received.map(h => h[KnownHeader.IDEMPOTENCY_KEY])).toEqual(['order-1', 'order-1']);

        received.length = 0;
        await clientWith({}).post(`${baseUrl}/lost-once`, {}, { attempts: 2, idempotencyKey: { value: 'order-2', header: 'PayPal-Request-Id' } });
        expect(received.map(h => h['paypal-request-id'])).toEqual(['order-2', 'order-2']);
        expect(received[0]?.[KnownHeader.IDEMPOTENCY_KEY]).toBeUndefined();
    });
});

describe('a request that could not connect', () => {
    let refusedUrl: string;

    beforeAll(async () => {
        // a port that was just let go, which refuses the connection. Not port 1: fetch refuses it as a bad port
        // before connecting at all
        const closed: Server = createServer();
        await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
        refusedUrl = `http://127.0.0.1:${(closed.address() as AddressInfo).port}/payments`;
        await new Promise<void>((resolve, reject) => closed.close((err) => err ? reject(err) : resolve()));
    });

    it('says it was not sent', async () => {
        await expect(clientWith({ circuitBreaker: false }).post(refusedUrl, {}))
            .rejects.toMatchObject({ name: 'HttpClientError', mayHaveBeenSent: false, requestData: { method: HttpMethod.POST, url: refusedUrl } });
    });

    it('repeats a POST, as nothing of it was sent', async () => {
        let dispatches: number = 0;
        const agent: Agent = new Agent();
        const counting: HttpClientDispatcher = {
            dispatch: (...args: Parameters<Agent['dispatch']>): boolean => {
                dispatches++;
                return agent.dispatch(...args);
            }
        };

        await expect(clientWith({ circuitBreaker: false }).post(refusedUrl, {}, { attempts: 3, dispatcher: counting }))
            .rejects.toMatchObject({ mayHaveBeenSent: false });
        expect(dispatches).toBe(3);
        await agent.close();
    });
});

describe('the signal of a call', () => {
    let server: Server;
    let baseUrl: string;

    beforeAll(async () => {
        const app: express.Express = express();
        app.post('/slow', (_req, res) => {
            setTimeout(() => res.json({}), 2000);
        });
        server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    });

    it('ends the call with its reason once it aborts, outside any request', async () => {
        const controller: AbortController = new AbortController();
        const reason: Error = new Error('The job gave up.');
        setTimeout(() => controller.abort(reason), 100);

        await expect(clientWith({}).post(`${baseUrl}/slow`, {}, { signal: controller.signal })).rejects.toBe(reason);
    });
});

describe('circuit breaker', () => {
    let down: Server;
    let downUrl: string;
    let up: Server;
    let upUrl: string;
    /**
     * How many requests reached the origin that is down.
     */
    let downRequests: number = 0;
    /**
     * What the origin that is down answers.
     */
    let downStatus: number = 503;

    /**
     * Starts a server.
     * @param app - What it serves.
     * @returns The server and its url.
     */
    async function listen(app: express.Express): Promise<[Server, string]> {
        const server: Server = createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        return [server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`];
    }

    beforeAll(async () => {
        const downApp: express.Express = express();
        downApp.get('/status', (_req, res) => {
            downRequests++;
            res.status(downStatus).json({});
        });
        [down, downUrl] = await listen(downApp);
        const upApp: express.Express = express();
        upApp.get('/status', (_req, res) => {
            res.json({});
        });
        [up, upUrl] = await listen(upApp);
    });

    afterAll(async () => {
        await Promise.all([down, up].map(async s => await new Promise<void>((resolve, reject) => s.close((err) => err ? reject(err) : resolve()))));
    });

    beforeEach(() => {
        downRequests = 0;
        downStatus = 503;
    });

    /**
     * What a call ends with.
     * @param call - The call.
     * @returns The error it rejected with, or undefined when it resolved.
     */
    async function failureOf(call: Promise<unknown>): Promise<unknown> {
        return await call.then(() => undefined, (error: unknown) => error);
    }

    it('refuses requests to an origin that failed too often in a row without sending them, and only to that origin', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: { failuresToOpen: 2, openForInMs: Ms.MINUTE } });

        expect(await failureOf(http.get(`${downUrl}/status`))).toMatchObject({ responseData: { status: 503 } });
        expect(await failureOf(http.get(`${downUrl}/status`))).toMatchObject({ responseData: { status: 503 } });

        const refused: unknown = await failureOf(http.get(`${downUrl}/status`));
        expect(refused).toBeInstanceOf(CircuitOpenError);
        expect(refused).toBeInstanceOf(HttpClientError);
        expect(refused).toMatchObject({ origin: downUrl });
        expect(downRequests).toBe(2);

        expect((await http.get(`${upUrl}/status`)).status).toBe(200);
    });

    it('stops retrying once the circuit opens', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: { failuresToOpen: 2, openForInMs: Ms.MINUTE } });

        expect(await failureOf(http.get(`${downUrl}/status`, { attempts: 5 }))).toBeInstanceOf(CircuitOpenError);
        expect(downRequests).toBe(2);
    });

    it('lets one request through after openForInMs, and closes when it is answered', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: { failuresToOpen: 2, openForInMs: 200 } });
        await failureOf(http.get(`${downUrl}/status`));
        await failureOf(http.get(`${downUrl}/status`));

        await wait(250);
        downStatus = 200;
        expect((await http.get(`${downUrl}/status`)).status).toBe(200);

        // closed: a single failure no longer opens it
        downStatus = 503;
        await failureOf(http.get(`${downUrl}/status`));
        expect(await failureOf(http.get(`${downUrl}/status`))).toMatchObject({ responseData: { status: 503 } });
        expect(downRequests).toBe(5);
    });

    it('opens again at once when the request let through fails', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: { failuresToOpen: 2, openForInMs: 200 } });
        await failureOf(http.get(`${downUrl}/status`));
        await failureOf(http.get(`${downUrl}/status`));

        await wait(250);
        expect(await failureOf(http.get(`${downUrl}/status`))).toMatchObject({ responseData: { status: 503 } });
        expect(await failureOf(http.get(`${downUrl}/status`))).toBeInstanceOf(CircuitOpenError);
        expect(downRequests).toBe(3);
    });

    it('counts any answer below 500 as the origin being up', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: { failuresToOpen: 2, openForInMs: Ms.MINUTE } });

        await failureOf(http.get(`${downUrl}/status`));
        downStatus = 429;
        await failureOf(http.get(`${downUrl}/status`));
        downStatus = 503;
        await failureOf(http.get(`${downUrl}/status`));

        expect(await failureOf(http.get(`${downUrl}/status`))).toMatchObject({ responseData: { status: 503 } });
        expect(downRequests).toBe(4);
    });

    it('counts a request that got no answer as a failure', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: { failuresToOpen: 2, openForInMs: Ms.MINUTE } });
        // port 1 refuses the connection at once
        await failureOf(http.get('http://127.0.0.1:1/status'));
        await failureOf(http.get('http://127.0.0.1:1/status'));

        expect(await failureOf(http.get('http://127.0.0.1:1/status'))).toBeInstanceOf(CircuitOpenError);
    });

    it('is on by default, opening after five failures in a row', async () => {
        const http: HttpClientInterface = clientWith({});
        for (let i: number = 0; i < 5; i++) {
            await failureOf(http.get(`${downUrl}/status`));
        }

        expect(await failureOf(http.get(`${downUrl}/status`))).toBeInstanceOf(CircuitOpenError);
        expect(downRequests).toBe(5);
    });

    it('sends every request when the application turns it off', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: false });
        for (let i: number = 0; i < 8; i++) {
            expect(await failureOf(http.get(`${downUrl}/status`))).toMatchObject({ responseData: { status: 503 } });
        }
        expect(downRequests).toBe(8);
    });
});

describe('retries, body reads and the dispatcher', () => {
    let server: Server;
    let baseUrl: string;
    /**
     * The method of every request the server was sent, in order.
     */
    const received: string[] = [];
    /**
     * The status the server answers with, set per case.
     */
    let responseStatus: number = 200;
    /**
     * The Retry-After the server names, in seconds, or undefined to send none.
     */
    let retryAfterSeconds: number | undefined = undefined;
    /**
     * Comfortably over the 10mb the client allows a body it was told nothing about.
     */
    const oversizedBodyBytes: number = 12 * 1024 * 1024;

    beforeAll(async () => {
        server = createServer((req, res) => {
            received.push(req.method ?? '');
            if (req.url === '/oversized-body') {
                // chunked, with no content-length, which is the case counting the body exists for:
                // an upstream is free to omit the length or to lie about it
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(`"${'x'.repeat(oversizedBodyBytes)}"`);
                return;
            }
            if (req.url === '/oversized-declared-body') {
                res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(oversizedBodyBytes) });
                res.end(`"${'x'.repeat(oversizedBodyBytes - 2)}"`);
                return;
            }
            if (req.url === '/slow-head') {
                // the whole answer, once the upstream is done thinking. Well past the 200 ms of the Agent below, as
                // undici checks its timeouts about once a second
                setTimeout(() => {
                    res.writeHead(200, { 'content-type': 'application/json' });
                    res.end('{}');
                }, 2500);
                return;
            }
            if (req.url === '/slow-body') {
                // the head arrives at once, the body never finishes: a slow upstream, or one that
                // died after flushing its head
                res.writeHead(200, { 'content-type': 'application/json' });
                res.write('{"partial":');
                return;
            }
            res.writeHead(responseStatus, {
                'content-type': 'application/json',
                ...retryAfterSeconds == undefined ? {} : { 'retry-after': String(retryAfterSeconds) }
            });
            res.end('{}');
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
    });

    beforeEach(() => {
        received.length = 0;
        retryAfterSeconds = undefined;
    });

    // off, because every case is about what one request does against one origin answering 5xx on
    // purpose: the breaker would carry the failures of one case into the next
    const withoutBreaker: () => HttpClientInterface = () => clientWith({ circuitBreaker: false });

    it('does not retry a GET that came back as a client error', async () => {
        responseStatus = 400;

        await expect(withoutBreaker().get(`${baseUrl}/bad-request`, { attempts: 3 })).rejects.toThrow();

        // a 400 never becomes a 200 however often it is asked
        expect(received).toHaveLength(1);
    });

    it('does not re-submit a POST that came back as a conflict', async () => {
        responseStatus = 409;

        await expect(withoutBreaker().post(`${baseUrl}/payments`, { amount: 100 }, { attempts: 3 })).rejects.toThrow();

        // retrying a POST the server already rejected as a duplicate would charge the customer again
        expect(received).toEqual(['POST']);
    });

    it('still retries a server error, which is the case retries exist for', async () => {
        responseStatus = 503;

        await expect(withoutBreaker().get(`${baseUrl}/unavailable`, { attempts: 3 })).rejects.toThrow();

        // the control for the two above: retrying is classified, not switched off
        expect(received).toHaveLength(3);
    });

    it('re-sends a POST the server refused to look at', async () => {
        responseStatus = 429;

        await expect(withoutBreaker().post(`${baseUrl}/payments`, { amount: 100 }, { attempts: 3 })).rejects.toThrow();

        // a 429 counted the request and refused it, so it cannot have charged anything: the one case
        // where repeating a non-idempotent request is safe
        expect(received).toEqual(['POST', 'POST', 'POST']);
    });

    it('waits between attempts instead of firing them back to back', async () => {
        responseStatus = 503;
        const startedAt: number = Date.now();

        await expect(withoutBreaker().get(`${baseUrl}/unavailable`, { attempts: 4 })).rejects.toThrow();

        // three waits over a doubling window, each at least half of it: 125 + 250 + 500. Only half
        // the window is random so that this floor exists - a delay that can roll near zero is a
        // backoff that sometimes does not back off
        expect(received).toHaveLength(4);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(875);
    }, 30000);

    it('waits as long as the server asked rather than guessing', async () => {
        responseStatus = 503;
        retryAfterSeconds = 1;
        const startedAt: number = Date.now();

        await expect(withoutBreaker().get(`${baseUrl}/unavailable`, { attempts: 2 })).rejects.toThrow();

        expect(received).toHaveLength(2);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1000);
    }, 30000);

    // the deadline covers the whole answer: one cleared once the head arrived would leave the body
    // read without any, and a dribbling or hung upstream holding the call open
    it('gives up on a response whose body never arrives', async () => {
        const startedAt: number = Date.now();

        await expect(withoutBreaker().get(`${baseUrl}/slow-body`, { timeoutInMs: 500 })).rejects.toThrow();

        expect(Date.now() - startedAt).toBeLessThan(5000);
    }, 15000);

    it('refuses a body larger than it is willing to hold, counted as it arrives', async () => {
        await expect(withoutBreaker().get(`${baseUrl}/oversized-body`)).rejects.toThrow('Could not read the response body');
    }, 30000);

    it('refuses a body that announces itself as too large before reading it', async () => {
        await expect(withoutBreaker().get(`${baseUrl}/oversized-declared-body`)).rejects.toThrow('Could not read the response body');
    }, 30000);

    /**
     * A dispatcher that refuses to connect, saying who it was.
     *
     * Stands in for a `ProxyAgent`, or an `Agent` carrying a CA bundle or a client certificate. One
     * that cannot connect proves a request went *through* it rather than around it, because the
     * server records nothing; one delegating to node's own would have reached the server either way.
     * @param name - What it calls itself when it refuses.
     * @returns The dispatcher.
     */
    function refusingDispatcher(name: string): HttpClientDispatcher {
        // only `dispatch` is on the path a fetch takes; writing the other twenty methods of
        // undici's Dispatcher would be mocking an interface this test does not own
        return {
            dispatch: () => {
                throw new Error(`refused by ${name}`);
            }
        };
    }

    /**
     * Every message in the chain of an error, joined.
     *
     * Fetch reports a failure on the connection path as `TypeError: fetch failed` with the reason on
     * `cause`, and the client wraps that again. `instanceof Error` cannot walk it: the TypeError is
     * built in node's realm, and jest runs a test file in a context of its own.
     * @param error - The error the client rejected with.
     * @returns The messages.
     */
    function causeChain(error: unknown): string {
        const messages: string[] = [];
        let current: unknown = error;
        while (typeof current === 'object' && current != undefined && 'message' in current) {
            messages.push(String(current.message));
            current = 'cause' in current ? current.cause : undefined;
        }
        return messages.join(' | ');
    }

    it('sends through the dispatcher the application configured', async () => {
        responseStatus = 200;
        const http: HttpClientInterface = clientWith({ circuitBreaker: false, dispatcher: refusingDispatcher('the corporate proxy') });

        const error: unknown = await http.get(`${baseUrl}/through-a-proxy`).catch((error_: unknown) => error_);

        expect(causeChain(error)).toContain('refused by the corporate proxy');
        expect(received).toHaveLength(0);
    });

    // mutual tls to one partner is a property of that destination rather than of the deployment, so
    // the request's dispatcher replaces the application's rather than layering over it
    it('lets one request go out through a different dispatcher than the rest', async () => {
        const http: HttpClientInterface = clientWith({ circuitBreaker: false, dispatcher: refusingDispatcher('the corporate proxy') });

        const error: unknown = await http
            .get(`${baseUrl}/mtls-partner`, { dispatcher: refusingDispatcher('the partner certificate') })
            .catch((error_: unknown) => error_);

        expect(causeChain(error)).toContain('refused by the partner certificate');
        expect(causeChain(error)).not.toContain('refused by the corporate proxy');
    });

    it('still sends when no dispatcher was named anywhere', async () => {
        responseStatus = 200;

        const res: HttpClientResponse = await clientWith({ circuitBreaker: false }).get(`${baseUrl}/no-dispatcher`);

        expect(res.status).toBe(200);
        expect(received).toHaveLength(1);
    });

    // the stand-ins above only show a request reaching a dispatcher: one built by undici, as an
    // application builds a proxy or a CA bundle, has to carry it all the way through undici's fetch
    it('sends through an Agent of undici', async () => {
        responseStatus = 200;
        const agent: Agent = new Agent({ connections: 1 });
        try {
            const res: HttpClientResponse = await clientWith({ circuitBreaker: false, dispatcher: agent }).get(`${baseUrl}/through-an-agent`);

            expect(res.status).toBe(200);
            expect(received).toHaveLength(1);
        }
        finally {
            await agent.close();
        }
    });

    // undici's own headersTimeout and bodyTimeout are five minutes each, and ended a request with a longer timeout
    // before it did. An Agent with 200 ms stands in for them, so the case takes seconds rather than five minutes: the
    // same timeouts of undici, which a timeout above its default replaces
    it('waits as long as a timeout longer than undici\'s own says, on the dispatcher it is sent over', async () => {
        responseStatus = 200;
        const agent: Agent = new Agent({ headersTimeout: 200, bodyTimeout: 200 });
        try {
            const http: HttpClientInterface = clientWith({ circuitBreaker: false, dispatcher: agent });

            const res: HttpClientResponse = await http.get(`${baseUrl}/slow-head`, { timeoutInMs: Ms.MINUTE * 10 });

            expect(res.status).toBe(200);
        }
        finally {
            await agent.close();
        }
    });

    it('leaves the timeouts of the dispatcher to a request with a timeout no longer than undici\'s own', async () => {
        const agent: Agent = new Agent({ headersTimeout: 200, bodyTimeout: 200 });
        try {
            const http: HttpClientInterface = clientWith({ circuitBreaker: false, dispatcher: agent });

            await expect(http.get(`${baseUrl}/slow-head`, { timeoutInMs: Ms.MINUTE * 5 })).rejects.toThrow();
        }
        finally {
            await agent.close();
        }
    });
});

describe('a body held as the chunks it was read in', () => {
    /**
     * One request as the server read it.
     */
    type ReceivedUpload = {
        url: string,
        contentLength: string | undefined,
        transferEncoding: string | undefined,
        body: string
    };

    let server: Server;
    let baseUrl: string;
    const received: ReceivedUpload[] = [];
    const chunks: Buffer[] = ['first chunk, ', 'second chunk, ', 'and the last'].map(chunk => Buffer.from(chunk));
    const sent: string = chunks.map(String).join('');

    beforeAll(async () => {
        server = createServer((req, res) => {
            // eslint-disable-next-line promise/prefer-await-to-then
            void text(req).then(body => {
                received.push({
                    url: req.url ?? '',
                    contentLength: req.headers['content-length'],
                    transferEncoding: req.headers['transfer-encoding'],
                    body
                });
                // the first attempt at /flaky is refused as unavailable, every one after it taken
                if (req.url === '/flaky' && received.filter(r => r.url === '/flaky').length === 1) {
                    res.writeHead(503).end();
                    return;
                }
                if (req.url === '/moved') {
                    res.writeHead(307, { location: '/target' }).end();
                    return;
                }
                if (req.url === '/refused') {
                    res.writeHead(400).end();
                    return;
                }
                res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
            });
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
    });

    beforeEach(() => {
        received.length = 0;
    });

    const http: () => HttpClientInterface = () => clientWith({ circuitBreaker: false });

    // a service such as s3 refuses an upload without a length, and a chunked one with it
    it('sends the chunks with their length, in one request', async () => {
        await http().put(`${baseUrl}/upload`, new HttpClientBufferedBody(chunks));

        expect(received).toStrictEqual([{ url: '/upload', contentLength: String(sent.length), transferEncoding: undefined, body: sent }]);
    });

    it('sends the chunks again on the next attempt', async () => {
        await http().put(`${baseUrl}/flaky`, new HttpClientBufferedBody(chunks), { attempts: 2 });

        expect(received.map(r => r.body)).toStrictEqual([sent, sent]);
    });

    it('sends the chunks again where a redirect leads', async () => {
        await http().put(`${baseUrl}/moved`, new HttpClientBufferedBody(chunks));

        expect(received.map(r => [r.url, r.body])).toStrictEqual([['/moved', sent], ['/target', sent]]);
    });

    // the error of a refused upload carries its body: the bytes of a part of a backup have no place in
    // a log line
    it('is described by its length in the error of a refused request', async () => {
        const error: unknown = await http().put(`${baseUrl}/refused`, new HttpClientBufferedBody(chunks))
            .catch((error_: unknown) => error_);

        expect(error).toBeInstanceOf(HttpClientError);
        expect(JsonUtilities.stringify(error instanceof HttpClientError ? error.requestData?.body : undefined))
            .toBe(JsonUtilities.stringify({ byteLength: sent.length }));
    });
});
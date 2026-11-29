import { createServer, Server, Socket } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource, RoundTripCounter } from 'zibri-testing';

import { Auth } from '../auth/decorators/auth.decorator';
import { repositoryTokenFor } from '../di/decorators/inject-repository.decorator';
import { inject } from '../di/inject.function';
import { BaseEntity } from '../entity/base-entity.model';
import { Entity } from '../entity/decorators/entity.decorator';
import { Property } from '../entity/decorators/property.decorator';
import { Controller } from '../routing/decorators/controller.decorator';
import { Get } from '../routing/decorators/get.decorator';
import { Ms } from '../utilities/ms';
import { TestTimeouts } from './constants';
import { fetchWithTimeoutDiagnosis } from './fetch-with-timeout-diagnosis.function';
import { defaultTestServerEntities, defaultTestServerRepositories } from './test-server/create-test-data-source.function';
import { StartedTestServer, startTestServer } from './test-server/start-test-server.function';

const TIMEOUT_IN_MS: number = 300;

@Entity({ allowOrphan: true })
class DiagnosedNote extends BaseEntity {
    @Property.string({ format: 'uuid' })
    tenantId!: string;

    @Property.string()
    text!: string;
}

/**
 * Lets every request the routes below hold go.
 */
const letGo: (() => void)[] = [];

async function holdUntilLetGo(): Promise<void> {
    await new Promise<void>(resolve => letGo.push(resolve));
}

@Controller('/diagnosed', { allowOrphan: true, timeoutInMs: Ms.MINUTE })
class DiagnosedController {
    @Auth.skip()
    @Get('/answered')
    answer(): string {
        return 'answered';
    }

    @Auth.skip()
    @Get('/held')
    async hold(): Promise<string> {
        await inject(repositoryTokenFor(DiagnosedNote)).findAll({ limit: 'all', acrossTenants: true });
        await holdUntilLetGo();
        return 'let go';
    }

    @Auth.skip()
    @Get('/blocking')
    async block(): Promise<string> {
        const until: number = performance.now() + (TIMEOUT_IN_MS * 2);
        while (performance.now() < until) {
            // the event loop of a machine that stalls, which no timer gets through
        }
        await holdUntilLetGo();
        return 'let go';
    }
}

/**
 * Keeps the main thread busy in the test itself, ahead of a request.
 */
function spinBeforeTheRequest(): void {
    const until: number = performance.now() + (TIMEOUT_IN_MS * 2);
    while (performance.now() < until) {
        // what the profile of a request that starts afterwards leaves out
    }
}

const roundTrips: RoundTripCounter = new RoundTripCounter();
let server: StartedTestServer | undefined;
let baseUrl: string;
// accepts connections and never reads from them, the way a server that never got the request looks
let silent: Server;
const silentSockets: Socket[] = [];
let silentUrl: string;

beforeAll(async () => {
    server = await startTestServer({
        controllers: [DiagnosedController],
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, DiagnosedNote],
                repositories: defaultTestServerRepositories,
                allowOrphan: true,
                roundTrips
            })
        ]
    });
    baseUrl = await server.start();
    silent = createServer(socket => silentSockets.push(socket));
    await new Promise<void>(resolve => silent.listen(0, '127.0.0.1', resolve));
    const address: ReturnType<Server['address']> = silent.address();
    silentUrl = `http://127.0.0.1:${typeof address === 'object' && address != undefined ? address.port : 0}`;
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    for (const release of letGo) {
        release();
    }
    for (const socket of silentSockets) {
        socket.destroy();
    }
    await new Promise(resolve => silent.close(resolve));
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

describe('fetching with a diagnosis of a request that is not answered in time', () => {
    it('hands over the response of a request that is answered', async () => {
        const res: Response = await fetchWithTimeoutDiagnosis(`${baseUrl}/diagnosed/answered`, {}, { timeoutInMs: TIMEOUT_IN_MS, roundTrips });

        expect(await res.text()).toContain('answered');
    });

    it('names a request the server received and stopped answering after what it asked its data source', async () => {
        const fetched: Promise<Response> = fetchWithTimeoutDiagnosis(`${baseUrl}/diagnosed/held`, {}, { timeoutInMs: TIMEOUT_IN_MS, roundTrips });

        await expect(fetched).rejects.toThrow(`GET /diagnosed/held was not answered within ${TIMEOUT_IN_MS} ms.`);
        await expect(fetched).rejects.toThrow('The server received it, and has not begun its response.');
        // among what else the server asked meanwhile, like the logs it writes to its data source
        await expect(fetched).rejects.toThrow(/What the server asked its data source meanwhile:\n(?:.*\n)*?\d+\. DiagnosedNote\.find\n/);
    });

    it('names how long the event loop was blocked, which a stalled machine shows as', async () => {
        const fetched: Promise<Response> = fetchWithTimeoutDiagnosis(`${baseUrl}/diagnosed/blocking`, {}, { timeoutInMs: TIMEOUT_IN_MS });
        const error: unknown = await fetched.catch((error_: unknown) => error_);

        const blocked: string | undefined = /blocked for at most (\d+) ms/.exec(error instanceof Error ? error.message : '')?.[1];
        expect(Number(blocked)).toBeGreaterThanOrEqual(TIMEOUT_IN_MS);
        // and what blocked it, by the time spent in it
        expect(error instanceof Error ? error.message : '').toMatch(/What the main thread spent its time on meanwhile:\n\d+ ms block .*fetch-with-timeout-diagnosis\.function\.test\.ts:\d+/);
    });

    it('names only what the main thread spent its time on during the request, not before it', async () => {
        spinBeforeTheRequest();
        const error: unknown = await fetchWithTimeoutDiagnosis(`${baseUrl}/diagnosed/held`, {}, { timeoutInMs: TIMEOUT_IN_MS })
            .catch((error_: unknown) => error_);

        const message: string = error instanceof Error ? error.message : '';
        expect(message).toContain('What the main thread spent its time on meanwhile:');
        expect(message).not.toContain('spinBeforeTheRequest');
    });

    it('names a request the server never received', async () => {
        await expect(fetchWithTimeoutDiagnosis(`${silentUrl}/diagnosed/held`, {}, { timeoutInMs: TIMEOUT_IN_MS }))
            .rejects.toThrow('The server never received it.');
    });
});
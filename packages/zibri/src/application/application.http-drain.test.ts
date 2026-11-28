import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { waitUntil } from '../__testing__/wait-until.function';
import { Auth } from '../auth/decorators/auth.decorator';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { defineProvider } from '../di/models/di-provider.model';
import { Logger } from '../logging/logger';
import { Controller } from '../routing/decorators/controller.decorator';
import { Get } from '../routing/decorators/get.decorator';
import { Ms } from '../utilities/ms';

const DRAIN_TIMEOUT_IN_MS: number = Ms.SECOND;

/**
 * Lets the request the route below holds go.
 */
let letGo: () => void = () => undefined;

/**
 * Whether the route below was reached.
 */
let held: boolean = false;

@Controller('/drain', { allowOrphan: true, timeoutInMs: Ms.MINUTE })
class HeldController {
    @Auth.skip()
    @Get('/held')
    async hold(): Promise<string> {
        held = true;
        await new Promise<void>(resolve => letGo = resolve);
        return 'let go';
    }
}

describe('shutting down while a request is still being answered', () => {
    let server: StartedTestServer;
    let baseUrl: string;
    // on the class rather than on an instance: the logger the application shuts down with is its own
    const warn: jest.SpiedFunction<Logger['warn']> = jest.spyOn(Logger.prototype, 'warn');

    beforeAll(async () => {
        server = await startTestServer({
            dataSources: [createInMemoryDataSource({ entities: defaultTestServerEntities, repositories: defaultTestServerRepositories })],
            providers: [
                ...defaultTestServerProviders,
                defineProvider({ token: ZIBRI_DI_TOKENS.HTTP_DRAIN_TIMEOUT_IN_MS, useFactory: () => DRAIN_TIMEOUT_IN_MS })
            ],
            controllers: [HeldController]
        });
        baseUrl = await server.start();
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        letGo();
        warn.mockRestore();
        await server.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('names the requests it ends once the drain timed out, without their query', async () => {
        const request: Promise<void> = (async () => {
            try {
                await fetch(`${baseUrl}/drain/held?token=secret`);
            }
            catch {
                // the shutdown ends the connection, which is what fails the request
            }
        })();
        await waitUntil(() => held);

        await server.shutdown();
        letGo();
        await request;

        const warnings: string[] = warn.mock.calls.map(call => String(call[0]));
        expect(warnings).toContain('requests were still running when the drain timed out, ending them: GET /drain/held');
    }, (DRAIN_TIMEOUT_IN_MS * 2) + TestTimeouts.inMemory.shutdown);
});
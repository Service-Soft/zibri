import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { defaultTestServerEntities, defaultTestServerRepositories } from '../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../__testing__/test-server/start-test-server.function';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { defineProvider } from '../../di/models/di-provider.model';
import { CorsOrigin } from '../../http/cors.middleware';
import { Ms } from '../../utilities/ms';
import { WebsocketController } from '../decorators/websocket-controller.decorator';
import { WebsocketRoute } from '../decorators/websocket-route.decorator';

/**
 * The page of another origin the api allows, like an admin app on a domain of its own.
 */
const ALLOWED_ORIGIN: CorsOrigin = 'https://admin.example.com';

@WebsocketController({ allowOrphan: true, eventPrefix: 'cors:' })
class CorsWsController {
    @WebsocketRoute('ping')
    ping(): string {
        return 'pong';
    }
}

let server: StartedTestServer;
let baseUrl: string;

/**
 * Asks the websocket server, as a browser on the given origin does, whether it may open a connection with the
 * access token in a header, before the long polling a connection starts with.
 * @param origin - The origin of the page.
 * @returns The answer to the preflight.
 */
async function preflight(origin: string): Promise<Response> {
    return await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' }
    });
}

beforeAll(async () => {
    server = await startTestServer({
        websocketControllers: [CorsWsController],
        security: { cors: { origins: [ALLOWED_ORIGIN] } },
        dataSources: [createInMemoryDataSource({ entities: defaultTestServerEntities, repositories: defaultTestServerRepositories })],
        providers: [
            ...defaultTestServerProviders,
            defineProvider({ token: ZIBRI_DI_TOKENS.WEBSOCKET_OPTIONS_INPUT, useValue: { messageRetentionInMs: Ms.MINUTE } })
        ]
    });
    baseUrl = await server.start();
});

afterAll(async () => {
    await server.shutdown();
});

describe('the cors of the websocket server', () => {
    it('lets a page of an origin the api allows connect, with its access token in a header', async () => {
        const res: Response = await preflight(ALLOWED_ORIGIN);

        expect(res.status).toBeLessThan(300);
        expect(res.headers.get('access-control-allow-origin')).toBe(ALLOWED_ORIGIN);
        expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
    });

    it('does not let a page of any other origin connect', async () => {
        const res: Response = await preflight('https://elsewhere.example.com');

        expect(res.headers.get('access-control-allow-origin')).toBeNull();
    });
});
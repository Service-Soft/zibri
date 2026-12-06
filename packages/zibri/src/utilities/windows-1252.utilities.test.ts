import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { ConflictError } from '../error-handling/errors/conflict.error';
import { Windows1252Utilities } from './windows-1252.utilities';

const dataSourceClass: ReturnType<typeof createInMemoryDataSource> = createInMemoryDataSource({
    entities: defaultTestServerEntities,
    repositories: defaultTestServerRepositories
});

describe('Windows1252Utilities', () => {
    let server: StartedTestServer;

    beforeAll(async () => {
        // nothing here stores anything: an initialized application, since `$ts` refuses to translate while one is
        // offline, which the message of a character refused is
        server = await startTestServer({ dataSources: [dataSourceClass] });
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('writes each character as the one byte Windows-1252 has for it, those of its own range too', () => {
        const text: string = 'Straße „Büro“ – 100 € ÿ';

        const bytes: Buffer = Windows1252Utilities.encode(text);

        expect(bytes).toHaveLength([...text].length);
        expect(new TextDecoder('windows-1252').decode(bytes)).toBe(text);
        expect([...bytes.subarray(0, 7)]).toStrictEqual([0x53, 0x74, 0x72, 0x61, 0xDF, 0x65, 0x20]);
        expect(bytes.includes(0x80)).toBe(true);
        expect(bytes.includes(0x84)).toBe(true);
    });

    it('refuses a character Windows-1252 does not have, naming it, rather than replacing it', () => {
        // eslint-disable-next-line cspell/spellchecker
        expect(() => Windows1252Utilities.encode('Łódź')).toThrow(ConflictError);
        // eslint-disable-next-line cspell/spellchecker
        expect(() => Windows1252Utilities.encode('Łódź')).toThrow('"Ł" (U+0141)');
    });

    it('refuses the bytes 0x80 to 0x9F as characters of their own, which Windows-1252 uses for others', () => {
        expect(() => Windows1252Utilities.encode('\u0080')).toThrow('U+0080');
    });
});
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { GermanTaxNumberUtilities } from './german-tax-number.utilities';

const dataSourceClass: ReturnType<typeof createInMemoryDataSource> = createInMemoryDataSource({
    entities: defaultTestServerEntities,
    repositories: defaultTestServerRepositories
});

describe('GermanTaxNumberUtilities', () => {
    let server: StartedTestServer;

    beforeAll(async () => {
        // nothing here stores anything: an initialized application, since `$ts` refuses to translate while one is
        // offline, which the message of a number refused is
        server = await startTestServer({ dataSources: [dataSourceClass] });
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('prints a number of ELSTER in the scheme of its state', () => {
        // Nordrhein-Westfalen, Baden-Württemberg, Bayern, Hessen and Berlin
        expect(GermanTaxNumberUtilities.resolvePrinted('5340057495554')).toBe('340/5749/5554');
        expect(GermanTaxNumberUtilities.resolvePrinted('2893081508152')).toBe('93/815/08152');
        expect(GermanTaxNumberUtilities.resolvePrinted('9181081508155')).toBe('181/815/08155');
        expect(GermanTaxNumberUtilities.resolvePrinted('2613081508153')).toBe('013/815/08153');
        expect(GermanTaxNumberUtilities.resolvePrinted('1121081508150')).toBe('21/815/08150');
    });

    it('refuses a number that is not in the format of ELSTER', () => {
        // printed already, too short, of no state, and without the 0 after the tax office
        for (const taxNumber of ['340/5749/5554', '534005749555', '6340057495554', '5340157495554']) {
            expect(() => GermanTaxNumberUtilities.resolvePrinted(taxNumber))
                .toThrow(`The tax number ${taxNumber} needs to be in the 13 digit format of ELSTER, such as 5340057495554.`);
        }
    });
});
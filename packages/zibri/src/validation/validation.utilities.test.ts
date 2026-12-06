import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { Property } from '../entity/decorators/property.decorator';
import { ValidationError } from '../error-handling/errors/validation.error';
import { JsonUtilities } from '../utilities/json.utilities';
import { BigNumber } from '../utilities/number.utilities';
import { ValidationUtilities } from './validation.utilities';

class Address {
    @Property.string()
    city!: string;
}

class Contact {
    @Property.string({ format: 'email' })
    email!: string;

    @Property.object({ cls: () => Address })
    address!: Address;
}

class Payment {
    @Property.date()
    day!: Date;

    @Property.number({ format: 'bignumber' })
    amount!: BigNumber;
}

describe('ValidationUtilities', () => {
    let server: StartedTestServer | undefined;

    beforeAll(async () => {
        // in memory: nothing here reads a table
        server = await startTestServer({ dataSources: [createInMemoryDataSource({ entities: defaultTestServerEntities, repositories: defaultTestServerRepositories })] });
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    it('answers a value that follows its model', async () => {
        const value: unknown = { email: 'ada@example.com', address: { city: 'Example city' } };
        expect(await ValidationUtilities.resolveValidated(Contact, value)).toEqual(value);
    });

    it('reads a date and a BigNumber given as text as the model, like a json request body', async () => {
        const payment: Payment = await ValidationUtilities.resolveValidated(Payment, JsonUtilities.parse('{ "day": "2025-03-14", "amount": "1381.10" }'));
        expect(payment.day).toEqual(new Date('2025-03-14T00:00:00.000Z'));
        expect(payment.amount).toBeInstanceOf(BigNumber);
        expect(payment.amount.toFixed(2)).toBe('1381.10');
    });

    it('refuses a value that breaks its model, listing every problem', async () => {
        const error: unknown = await ValidationUtilities.resolveValidated(Contact, { email: 'no address', address: {} }).catch((error_: unknown) => error_);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error instanceof ValidationError && error.problems.map(problem => problem.key).sort()).toEqual(['address.city', 'email']);
    });
});
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../__testing__/constants';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../__testing__/test-server/start-test-server.function';
import { Repository } from '../data-source/repository/repository';
import { Transaction } from '../data-source/transaction/transaction.model';
import { repositoryTokenFor } from '../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { defineProvider } from '../di/models/di-provider.model';
import { Ms } from '../utilities/ms';
import { EmailServiceInterface } from './email-service.interface';
import { CreateEmailData } from './models/create-email-data.model';
import { EmailConfigInput } from './models/email-config.model';
import { Email } from './models/email.model';
import { EmailSendResult, EmailTransportInterface } from './transports/email-transport.interface';

const dataSourceClass: ReturnType<typeof createInMemoryDataSource> = createInMemoryDataSource({
    entities: defaultTestServerEntities,
    repositories: defaultTestServerRepositories
});

const config: EmailConfigInput = {
    maxEmailsPerHour: 1000,
    defaultSender: 'noreply@example.com',
    retryDelayInMs: Ms.MINUTE,
    failedRetentionInMs: 'forever'
};

/**
 * The subjects of the mails the transport was handed.
 */
const sent: string[] = [];

const transport: EmailTransportInterface = {
    name: 'RecordingEmailTransport',
    send: (email: Email): Promise<EmailSendResult> => {
        sent.push(email.subject);
        return Promise.resolve({ rejectedRecipients: [] });
    }
};

describe('EmailService — queuing in a transaction', () => {
    let server: StartedTestServer;
    let emailService: EmailServiceInterface;
    let emails: Repository<Email, CreateEmailData>;

    beforeAll(async () => {
        server = await startTestServer({
            dataSources: [dataSourceClass],
            providers: [
                ...defaultTestServerProviders,
                defineProvider({ token: ZIBRI_DI_TOKENS.EMAIL_CONFIG, useValue: config }),
                defineProvider({ token: ZIBRI_DI_TOKENS.EMAIL_TRANSPORT, useValue: transport })
            ]
        });
        emailService = inject(ZIBRI_DI_TOKENS.EMAIL_SERVICE);
        emails = inject(repositoryTokenFor(Email));
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    beforeEach(async () => {
        await emails.deleteAll({}, { acrossTenants: true });
        sent.length = 0;
    });

    async function queueIn(transaction: Transaction, subject: string): Promise<void> {
        await emailService.queue({ html: '<p>Your invoice</p>', subject, recipients: ['customer@example.com'] }, transaction);
    }

    it('sends a mail queued in a transaction once it is committed', async () => {
        const transaction: Transaction = await inject(dataSourceClass).startTransaction();
        await queueIn(transaction, 'Invoice 2026-0001');

        // nothing of it is visible before the commit, so nothing is sent
        await emailService.sendQueuedEmails();
        expect(sent).toEqual([]);

        await transaction.commit();
        await emailService.sendQueuedEmails();

        expect(sent).toEqual(['Invoice 2026-0001']);
    });

    it('never sends a mail queued in a transaction that is rolled back', async () => {
        const transaction: Transaction = await inject(dataSourceClass).startTransaction();
        await queueIn(transaction, 'Invoice 2026-0002');

        await transaction.rollback();
        await emailService.sendQueuedEmails();

        expect(sent).toEqual([]);
        expect(await emails.findAll({ acrossTenants: true })).toEqual([]);
    });
});
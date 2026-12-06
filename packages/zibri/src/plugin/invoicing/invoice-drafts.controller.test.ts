import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { type ErrorResponseBody, type InvoiceModel, type NewInvoiceDraftModel } from 'zibri-contract';

import { TestTimeouts } from '../../__testing__/constants';
import { MemberRoles } from '../../__testing__/mocks/entities/member-roles.enum';
import { type StartedTestServer } from '../../__testing__/test-server/start-test-server.function';
import { Repository } from '../../data-source/repository/repository';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { Controller } from '../../routing/decorators/controller.decorator';
import { type TenantServiceInterface } from '../../tenancy/tenant-service.interface';
import { InvoiceDraftsController } from './invoice-drafts.controller';
import { ADDRESS, callInvoicing, createInvoicingCaller, CUSTOMER_ID, type InvoicingAnswer, type InvoicingCaller, invoiceWritingTransport, sendInvoiceMails, shutdownInvoiceWritingServer, startInvoiceWritingServer } from './invoice-writing.cases';
import { InvoicingController } from './invoicing.controller';
import { Invoice } from './models/invoice.model';

// the routes reading and writing the invoices, at one path, as an application registers them

@Controller('/invoicing', { versions: 'all' })
class AppInvoicingController extends InvoicingController {}

@Controller('/invoicing/invoices', { versions: 'all' })
class AppInvoiceDraftsController extends InvoiceDraftsController {}

let server: StartedTestServer | undefined;

beforeAll(async () => {
    server = await startInvoiceWritingServer([AppInvoicingController, AppInvoiceDraftsController], []);
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await shutdownInvoiceWritingServer(server);
}, TestTimeouts.inMemory.shutdown);

beforeEach(() => {
    invoiceWritingTransport.sends.length = 0;
});

const DRAFT: NewInvoiceDraftModel = {
    recipientId: CUSTOMER_ID,
    items: [{ name: 'Hosting', amount: 1, amountUnit: { code: 'C62', displayName: 'Pieces' }, vat: { categoryCode: 'S', rate: 19 }, price: 15 }],
    date: new Date('2026-12-01T09:00:00.000Z'),
    performanceDate: new Date('2026-12-31T09:00:00.000Z'),
    performancePeriod: { start: new Date('2026-12-01T09:00:00.000Z'), end: new Date('2026-12-31T09:00:00.000Z') },
    dueDate: new Date('2026-12-15T09:00:00.000Z'),
    textBeforeItems: [],
    textAfterItems: [],
    currency: 'EUR'
};

describe('the routes writing the invoices', () => {
    it('create a draft with the address of its recipient, change it, issue and mail it, and mail it again', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);

        const created: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', 'invoices', writer, DRAFT);
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ recipientId: CUSTOMER_ID, customerAddressData: ADDRESS, currency: 'EUR', issuedAt: null });
        expect(created.body.number).toMatch(/^TEMP-/);

        const changed: InvoicingAnswer<InvoiceModel> = await callInvoicing('PATCH', `invoices/${created.body.id}`, writer, { textBeforeItems: ['Thank you.'] });
        expect([changed.status, changed.body.textBeforeItems]).toEqual([200, ['Thank you.']]);
        expect(await sendInvoiceMails()).toEqual([]);

        const issued: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', `invoices/${created.body.id}/issue`, writer);
        expect(issued.status).toBe(200);
        expect(issued.body.number).not.toMatch(/^TEMP-/);
        expect(issued.body.issuedAt).not.toBeNull();
        const [mail] = await sendInvoiceMails();
        if (mail == undefined) {
            throw new Error('The invoice was not mailed.');
        }
        expect(mail).toMatchObject({
            recipients: ['billing@great-company.com'],
            bcc: ['books@example-company.com'],
            replyTo: 'info@example-company.com',
            subject: `Invoice ${issued.body.number}`
        });
        expect(mail.html).toContain(`${issued.body.number} of`);
        expect(mail.attachments?.map(a => a.filename)).toEqual([`${issued.body.number}.pdf`]);

        invoiceWritingTransport.sends.length = 0;
        expect((await callInvoicing('POST', `invoices/${created.body.id}/resend-mail`, writer)).status).toBe(204);
        expect((await sendInvoiceMails()).map(m => m.subject)).toEqual([`Invoice ${issued.body.number}`]);
    });

    it('cancel an issued invoice by a credit note, which is mailed', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const draft: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', 'invoices', writer, DRAFT);
        const issued: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', `invoices/${draft.body.id}/issue`, writer);
        await sendInvoiceMails();
        invoiceWritingTransport.sends.length = 0;

        const creditNote: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', `invoices/${issued.body.id}/cancel`, writer);

        expect(creditNote.status).toBe(201);
        expect(creditNote.body).toMatchObject({ type: 'CREDIT_NOTE', recipientId: CUSTOMER_ID, performancePeriod: issued.body.performancePeriod });
        expect((await sendInvoiceMails()).map(m => m.subject)).toEqual([`Credit note ${creditNote.body.number} for invoice ${issued.body.number}`]);
    });

    it('refuse to change, delete or issue again an issued invoice, and to mail a draft', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const draft: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', 'invoices', writer, DRAFT);
        expect((await callInvoicing('POST', `invoices/${draft.body.id}/resend-mail`, writer)).status).toBe(409);
        await callInvoicing('POST', `invoices/${draft.body.id}/issue`, writer);

        const changed: InvoicingAnswer<ErrorResponseBody> = await callInvoicing('PATCH', `invoices/${draft.body.id}`, writer, { textBeforeItems: [] });
        const deleted: InvoicingAnswer<ErrorResponseBody> = await callInvoicing('DELETE', `invoices/${draft.body.id}`, writer);
        const again: InvoicingAnswer<ErrorResponseBody> = await callInvoicing('POST', `invoices/${draft.body.id}/issue`, writer);

        expect([changed.status, deleted.status, again.status]).toEqual([409, 409, 409]);
    });

    it('delete a draft', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const draft: InvoicingAnswer<InvoiceModel> = await callInvoicing('POST', 'invoices', writer, DRAFT);

        expect((await callInvoicing('DELETE', `invoices/${draft.body.id}`, writer)).status).toBe(204);
        expect((await callInvoicing('GET', `invoices/${draft.body.id}`, writer)).status).toBe(404);
    });

    it('refuse a recipient the application does not have, and a caller who may only read', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const reader: InvoicingCaller = await createInvoicingCaller(MemberRoles.USER);

        expect((await callInvoicing('POST', 'invoices', writer, { ...DRAFT, recipientId: 'nobody' })).status).toBe(404);
        expect((await callInvoicing('POST', 'invoices', reader, DRAFT)).status).toBe(403);
        await expect(inject<TenantServiceInterface>(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
            writer.tenantId,
            async () => await inject<Repository<Invoice>>(repositoryTokenFor(Invoice)).findAll()
        )).resolves.toEqual([]);
    });
});
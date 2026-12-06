import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { type NewRecurringInvoiceModel, type RecurringInvoiceModel } from 'zibri-contract';

import { TestTimeouts } from '../../__testing__/constants';
import { MemberRoles } from '../../__testing__/mocks/entities/member-roles.enum';
import { type StartedTestServer } from '../../__testing__/test-server/start-test-server.function';
import { Repository } from '../../data-source/repository/repository';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { inject } from '../../di/inject.function';
import { Controller } from '../../routing/decorators/controller.decorator';
import { type TenantServiceInterface } from '../../tenancy/tenant-service.interface';
import { Ms } from '../../utilities/ms';
import { ADDRESS, callInvoicing, createInvoicingCaller, CUSTOMER_ID, CUSTOMER_WITHOUT_EMAIL_ID, type InvoicingAnswer, type InvoicingCaller, invoiceWritingTransport, sendInvoiceMails, shutdownInvoiceWritingServer, startInvoiceWritingServer } from './invoice-writing.cases';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { Invoice } from './models/invoice.model';
import { RecurringInvoiceOccurrence } from './models/recurring-invoice-occurrence.model';
import { RecurringInvoice } from './models/recurring-invoice.model';
import { RecurringInvoicesController } from './recurring-invoices.controller';

// the routes of the recurring invoices, as an application registers them, and the daily run billing their periods,
// called for the days of the test. A recurring invoice is active from the day it is created, today, so every day of
// the test is a first of a month after today

@Controller('/invoicing/recurring-invoices', { versions: 'all' })
class AppRecurringInvoicesController extends RecurringInvoicesController {}

/**
 * The first day of a month after this one.
 * @param months - How many months after this one.
 * @returns The day, at its midnight UTC.
 */
function firstOfMonth(months: number): Date {
    const today: Date = new Date();
    return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months, 1));
}

/**
 * The day before a day.
 * @param day - The day.
 * @returns The day before.
 */
function dayBefore(day: Date): Date {
    return new Date(day.getTime() - Ms.DAY);
}

/**
 * Bills the periods of the recurring invoices of the tenant of a caller due at noon of a day, as the daily run does.
 * @param caller - Whose tenant.
 * @param day - The day.
 * @returns The invoices created.
 */
async function billDue(caller: InvoicingCaller, day: Date): Promise<Invoice[]> {
    return await inject<TenantServiceInterface>(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        caller.tenantId,
        async () => await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.RECURRING_INVOICE_SERVICE)
            .createDueInvoices(new Date(day.getTime() + (12 * Ms.HOUR)))
    );
}

/**
 * The invoices of the tenant of a caller.
 * @param caller - Whose tenant.
 * @returns The invoices.
 */
async function findInvoices(caller: InvoicingCaller): Promise<Invoice[]> {
    return await inject<TenantServiceInterface>(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        caller.tenantId,
        async () => await inject<Repository<Invoice>>(repositoryTokenFor(Invoice)).findAll({ order: { date: 'ASC' } })
    );
}

const MONTHLY: NewRecurringInvoiceModel = {
    recipientId: CUSTOMER_ID,
    items: [{ name: 'Hosting', amount: 1, amountUnit: { code: 'C62', displayName: 'Pieces' }, vat: { categoryCode: 'S', rate: 19 }, price: 15 }],
    currency: 'EUR',
    textBeforeItems: ['For the hosting of the month:'],
    textAfterItems: [],
    recurrence: { every: 1, unit: 'month' },
    startsOn: firstOfMonth(1).toISOString(),
    timezone: 'Europe/Berlin',
    daysToPay: 14,
    billedIn: 'advance',
    creates: 'draft'
};

let server: StartedTestServer | undefined;

beforeAll(async () => {
    server = await startInvoiceWritingServer([AppRecurringInvoicesController], [RecurringInvoice, RecurringInvoiceOccurrence]);
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await shutdownInvoiceWritingServer(server);
}, TestTimeouts.inMemory.shutdown);

beforeEach(() => {
    invoiceWritingTransport.sends.length = 0;
});

describe('the recurring invoices', () => {
    it('bill each month in advance by a draft stating it, once, and the months missed by the daily run as well', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const created: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing('POST', 'recurring-invoices', writer, MONTHLY);
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ billedIn: 'advance', creates: 'draft', pausedAt: null });

        expect(await billDue(writer, dayBefore(firstOfMonth(1)))).toEqual([]);
        const [first, ...more] = await billDue(writer, firstOfMonth(1));

        expect(more).toEqual([]);
        expect(first).toMatchObject({
            recipientId: CUSTOMER_ID,
            customerAddressData: ADDRESS,
            issuedAt: null,
            date: firstOfMonth(1),
            dueDate: new Date(firstOfMonth(1).getTime() + (14 * Ms.DAY)),
            performanceDate: dayBefore(firstOfMonth(2)),
            performancePeriod: { start: firstOfMonth(1), end: dayBefore(firstOfMonth(2)) },
            textBeforeItems: ['For the hosting of the month:']
        });
        expect(first?.number).toMatch(/^TEMP-/);
        expect(await billDue(writer, firstOfMonth(1))).toEqual([]);

        const missed: Invoice[] = await billDue(writer, firstOfMonth(3));

        expect(missed.map(invoice => invoice.performancePeriod?.start)).toEqual([firstOfMonth(2), firstOfMonth(3)]);
        expect(await sendInvoiceMails()).toEqual([]);
    });

    it('bill a month in arrears on the day after it, issued and mailed', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        await callInvoicing('POST', 'recurring-invoices', writer, { ...MONTHLY, billedIn: 'arrears', creates: 'issued' });

        expect(await billDue(writer, firstOfMonth(1))).toEqual([]);
        const [issued] = await billDue(writer, firstOfMonth(2));

        expect(issued).toMatchObject({ date: firstOfMonth(2), performancePeriod: { start: firstOfMonth(1), end: dayBefore(firstOfMonth(2)) } });
        expect(issued?.issuedAt).not.toBeNull();
        expect(issued?.number).not.toMatch(/^TEMP-/);
        expect((await sendInvoiceMails()).map(mail => mail.subject)).toEqual([`Invoice ${issued?.number}`]);
    });

    it('keep the draft of a month that fails to issue, for a person to issue', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        await callInvoicing('POST', 'recurring-invoices', writer, { ...MONTHLY, recipientId: CUSTOMER_WITHOUT_EMAIL_ID, creates: 'issued' });

        const [draft] = await billDue(writer, firstOfMonth(1));

        expect(draft).toMatchObject({ recipientId: CUSTOMER_WITHOUT_EMAIL_ID, issuedAt: null });
        expect(await billDue(writer, firstOfMonth(1))).toEqual([]);
        expect(await sendInvoiceMails()).toEqual([]);
    });

    it('bill no month while paused, and none past the count of the recurrence', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const counted: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing(
            'POST',
            'recurring-invoices',
            writer,
            { ...MONTHLY, recurrence: { every: 1, unit: 'month', count: 2 } }
        );
        const paused: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing('POST', 'recurring-invoices', writer, MONTHLY);
        const pausing: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing('PATCH', `recurring-invoices/${paused.body.id}`, writer, { paused: true });
        expect(pausing.body.pausedAt).not.toBeNull();

        const billed: Invoice[] = await billDue(writer, firstOfMonth(4));

        expect(billed.map(invoice => invoice.performancePeriod?.start)).toEqual([firstOfMonth(1), firstOfMonth(2)]);
        expect((await callInvoicing<RecurringInvoiceModel>('GET', `recurring-invoices/${counted.body.id}`, writer)).body.id).toBe(counted.body.id);
        const resumed: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing('PATCH', `recurring-invoices/${paused.body.id}`, writer, { paused: false });
        expect(resumed.body.pausedAt).toBeNull();
    });

    it('are listed by their recipient, changed and deleted, which keeps their invoices', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const created: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing('POST', 'recurring-invoices', writer, MONTHLY);
        await callInvoicing('POST', 'recurring-invoices', writer, { ...MONTHLY, recipientId: CUSTOMER_WITHOUT_EMAIL_ID });

        const listed: InvoicingAnswer<RecurringInvoiceModel[]> = await callInvoicing('GET', `recurring-invoices?recipientId=${CUSTOMER_ID}`, writer);
        expect(listed.body.map(recurring => recurring.id)).toEqual([created.body.id]);
        const changed: InvoicingAnswer<RecurringInvoiceModel> = await callInvoicing(
            'PATCH',
            `recurring-invoices/${created.body.id}`,
            writer,
            { textBeforeItems: ['For the hosting:'], daysToPay: 30 }
        );
        expect(changed.body).toMatchObject({ textBeforeItems: ['For the hosting:'], daysToPay: 30, recipientId: CUSTOMER_ID });
        await billDue(writer, firstOfMonth(1));

        expect((await callInvoicing('DELETE', `recurring-invoices/${created.body.id}`, writer)).status).toBe(204);

        expect((await callInvoicing('GET', `recurring-invoices/${created.body.id}`, writer)).status).toBe(404);
        expect((await findInvoices(writer)).filter(invoice => invoice.recipientId === CUSTOMER_ID)).toHaveLength(1);
    });

    it('refuse a recurrence that does not fit, a recipient the application does not have, and a caller who may only read', async () => {
        const writer: InvoicingCaller = await createInvoicingCaller(MemberRoles.ADMIN);
        const reader: InvoicingCaller = await createInvoicingCaller(MemberRoles.USER);

        const misfit: InvoicingAnswer<unknown> = await callInvoicing(
            'POST',
            'recurring-invoices',
            writer,
            { ...MONTHLY, recurrence: { every: 1, unit: 'month', weekdays: [1] } }
        );
        const unknown: InvoicingAnswer<unknown> = await callInvoicing('POST', 'recurring-invoices', writer, { ...MONTHLY, recipientId: 'nobody' });
        const forbidden: InvoicingAnswer<unknown> = await callInvoicing('POST', 'recurring-invoices', reader, MONTHLY);

        expect([misfit.status, unknown.status, forbidden.status]).toEqual([400, 404, 403]);
        expect((await callInvoicing('GET', 'recurring-invoices', reader)).status).toBe(200);
    });
});
import { Repository } from '../../../data-source/repository/repository';
import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { UniqueConstraintViolationError } from '../../../data-source/unique-constraint-violation.error';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { Injectable } from '../../../di/decorators/injectable.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { NoProviderError } from '../../../di/errors/no-provider.error';
import { inject } from '../../../di/inject.function';
import { type Recurrence } from '../../../recurrence/recurrence.model';
import { RecurrenceUtilities } from '../../../recurrence/recurrence.utilities';
import { Ms } from '../../../utilities/ms';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../invoicing.tokens';
import { type Invoice } from '../models/invoice.model';
import { type NewRecurringInvoice } from '../models/new-recurring-invoice.model';
import { type RecurringInvoiceChange } from '../models/recurring-invoice-change.model';
import { RecurringInvoiceOccurrence } from '../models/recurring-invoice-occurrence.model';
import { RecurringInvoice } from '../models/recurring-invoice.model';
import { type InvoiceRecipientServiceInterface } from './invoice-recipient-service.interface';
import { type InvoiceWritingServiceInterface } from './invoice-writing-service.interface';
import { type RecurringInvoiceServiceInterface } from './recurring-invoice-service.interface';

/**
 * A period of a recurring invoice, and the day it is billed on.
 */
type DuePeriod = {
    /**
     * Its first day, a day of the recurrence.
     */
    start: Date,
    /**
     * Its last day, the day before the next day of the recurrence.
     */
    end: Date,
    /**
     * The day it is billed on, the day of its invoice.
     */
    billedOn: Date
};

// the most days one period of each unit spans, so that the day after the last period due is resolved as well
const UNIT_DAYS: Record<Recurrence['unit'], number> = { day: 1, week: 7, month: 31, year: 366 };

/**
 * Default implementation of the recurring invoice service. Replaceable through
 * `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.RECURRING_INVOICE_SERVICE`.
 */
@Injectable({ register: 'onUse' })
export class RecurringInvoiceService implements RecurringInvoiceServiceInterface {
    // read when used, so that an application without recurring invoices needs none of their tables
    private get recurringInvoiceRepository(): Repository<RecurringInvoice> {
        return inject(repositoryTokenFor(RecurringInvoice));
    }

    private get occurrenceRepository(): Repository<RecurringInvoiceOccurrence> {
        return inject(repositoryTokenFor(RecurringInvoiceOccurrence));
    }

    private get writingService(): InvoiceWritingServiceInterface {
        return inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_WRITING_SERVICE);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async findRecurringInvoices(recipientId: string | undefined): Promise<RecurringInvoice[]> {
        return await this.recurringInvoiceRepository.findAll({
            where: recipientId == undefined ? {} : { recipientId },
            order: { activeFrom: 'DESC', id: 'ASC' },
            limit: 'all'
        });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async findRecurringInvoice(id: string): Promise<RecurringInvoice> {
        return await this.recurringInvoiceRepository.findById(id);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async createRecurringInvoice(data: NewRecurringInvoice): Promise<RecurringInvoice> {
        RecurrenceUtilities.validateRecurrence(data.recurrence, data.startsOn);
        // the recipient and the mail are needed once a period is due, which is refused now rather than then
        await this.resolveRecipientService().resolveInvoiceAddress(data.recipientId);
        this.validateOutcome(data.creates);
        return await this.recurringInvoiceRepository.create({
            recipientId: data.recipientId,
            items: data.items,
            currency: data.currency,
            textBeforeItems: data.textBeforeItems,
            textAfterItems: data.textAfterItems,
            recurrence: data.recurrence,
            startsOn: data.startsOn,
            timezone: data.timezone,
            daysToPay: data.daysToPay,
            billedIn: data.billedIn,
            creates: data.creates,
            pausedAt: null,
            activeFrom: RecurrenceUtilities.resolveDay(new Date(), data.timezone)
        });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async updateRecurringInvoice(id: string, change: RecurringInvoiceChange): Promise<RecurringInvoice> {
        const stored: RecurringInvoice = await this.recurringInvoiceRepository.findById(id);
        RecurrenceUtilities.validateRecurrence(change.recurrence ?? stored.recurrence, change.startsOn ?? stored.startsOn);
        if (change.creates != undefined) {
            this.validateOutcome(change.creates);
        }
        const now: Date = new Date();
        // what decides the periods, changed: those billed before today are not billed after the fact, and neither are
        // those billed while it was paused
        const restarts: boolean = change.recurrence != undefined
            || change.startsOn != undefined
            || change.timezone != undefined
            || (change.paused === false && stored.pausedAt != undefined);
        const { paused, ...template } = change;
        const data: Partial<RecurringInvoice> = {
            ...template,
            ...paused === true && stored.pausedAt == undefined ? { pausedAt: now } : {},
            ...paused === false ? { pausedAt: null } : {},
            ...restarts ? { activeFrom: RecurrenceUtilities.resolveDay(now, change.timezone ?? stored.timezone) } : {}
        };
        return !Object.keys(data).length ? stored : await this.recurringInvoiceRepository.updateById(id, data);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async deleteRecurringInvoice(id: string): Promise<void> {
        await this.recurringInvoiceRepository.findById(id);
        // its periods go along with it, and the invoices it created stay
        await this.recurringInvoiceRepository.dataSource.runInTransaction(async (transaction: Transaction) => {
            await this.occurrenceRepository.deleteAll({ recurringInvoiceId: id }, { transaction });
            await this.recurringInvoiceRepository.deleteById(id, { transaction });
        }, { maxAttempts: 3 });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async createDueInvoices(now: Date): Promise<Invoice[]> {
        const recurringInvoices: RecurringInvoice[] = await this.recurringInvoiceRepository.findAll({
            where: { pausedAt: null },
            limit: 'all'
        });
        const created: Invoice[] = [];
        for (const recurringInvoice of recurringInvoices) {
            // skipped when another run holds it: that run bills what is due, and the unique of each period is what
            // holds when the lease does not
            const invoices: Invoice[] | undefined = await inject(ZIBRI_DI_TOKENS.LEASE_SERVICE).withLease(
                { key: `zi.invoicing.recurring-invoice:${recurringInvoice.id}`, leaseInMs: Ms.MINUTE },
                async () => await this.createInvoicesOf(recurringInvoice, now)
            );
            created.push(...invoices ?? []);
        }
        return created;
    }

    /**
     * Bills the periods of a recurring invoice that are due and not billed.
     * @param recurringInvoice - The recurring invoice.
     * @param now - The moment the days are counted from.
     * @returns The invoices created.
     */
    protected async createInvoicesOf(recurringInvoice: RecurringInvoice, now: Date): Promise<Invoice[]> {
        const due: DuePeriod[] = this.resolveDuePeriods(recurringInvoice, now);
        if (!due.length) {
            return [];
        }
        const billed: Pick<RecurringInvoiceOccurrence, 'id' | 'occurrenceOn'>[] = await this.occurrenceRepository.findAll({
            where: { recurringInvoiceId: recurringInvoice.id, occurrenceOn: { oneOf: due.map(period => period.start) } },
            select: { id: true, occurrenceOn: true },
            limit: 'all'
        });
        const invoices: Invoice[] = [];
        for (const period of due) {
            if (billed.some(occurrence => occurrence.occurrenceOn.getTime() === period.start.getTime())) {
                continue;
            }
            const invoice: Invoice | undefined = await this.bill(recurringInvoice, period);
            if (invoice != undefined) {
                invoices.push(invoice);
            }
        }
        return invoices;
    }

    /**
     * Resolves the periods of a recurring invoice billed on a day from the day it is active to today. A period runs
     * from a day of the recurrence to the day before the next one, and is billed on its first day in advance, or on
     * the day after its last in arrears.
     * @param recurringInvoice - The recurring invoice.
     * @param now - The moment today is counted from.
     * @returns The periods, in their order.
     */
    protected resolveDuePeriods(recurringInvoice: RecurringInvoice, now: Date): DuePeriod[] {
        const { recurrence, startsOn, activeFrom, billedIn } = recurringInvoice;
        const today: Date = RecurrenceUtilities.resolveDay(now, recurringInvoice.timezone);
        const horizon: Date = new Date(today.getTime() + (((recurrence.every * UNIT_DAYS[recurrence.unit]) + 366) * Ms.DAY));
        // the days the periods billed start on, the first of those without its until and count: the next one past
        // the last ends it
        const starts: Date[] = RecurrenceUtilities.resolveOccurrences(recurrence, startsOn, today);
        const days: Date[] = RecurrenceUtilities.resolveOccurrences({ ...recurrence, until: null, count: null }, startsOn, horizon);
        const res: DuePeriod[] = [];
        for (const [index, start] of starts.entries()) {
            const next: Date | undefined = days[index + 1];
            if (next == undefined) {
                break;
            }
            const billedOn: Date = billedIn === 'advance' ? start : next;
            if (billedOn.getTime() >= activeFrom.getTime() && billedOn.getTime() <= today.getTime()) {
                res.push({ start, end: new Date(next.getTime() - Ms.DAY), billedOn });
            }
        }
        return res;
    }

    /**
     * Bills a period: creates its draft and records the period in one transaction, and issues the draft of one that
     * issues. A draft that fails to issue stays a draft, for a person to issue.
     * @param recurringInvoice - The recurring invoice.
     * @param period - The period.
     * @returns The invoice, or undefined when another run billed the period first or its draft could not be created.
     */
    protected async bill(recurringInvoice: RecurringInvoice, period: DuePeriod): Promise<Invoice | undefined> {
        let draft: Invoice;
        try {
            draft = await this.recurringInvoiceRepository.dataSource.runInTransaction(async (transaction: Transaction) => {
                const created: Invoice = await this.writingService.createDraft({
                    recipientId: recurringInvoice.recipientId,
                    items: recurringInvoice.items,
                    currency: recurringInvoice.currency,
                    textBeforeItems: recurringInvoice.textBeforeItems,
                    textAfterItems: recurringInvoice.textAfterItems,
                    date: period.billedOn,
                    performanceDate: period.end,
                    performancePeriod: { start: period.start, end: period.end },
                    dueDate: new Date(period.billedOn.getTime() + (recurringInvoice.daysToPay * Ms.DAY))
                }, transaction);
                // in the transaction of the draft, whose unique refuses the second run billing the same period
                await this.occurrenceRepository.create(
                    { recurringInvoiceId: recurringInvoice.id, occurrenceOn: period.start, invoiceId: created.id },
                    { transaction }
                );
                return created;
            }, { maxAttempts: 1 });
        }
        catch (error) {
            if (error instanceof UniqueConstraintViolationError) {
                return undefined;
            }
            // such as a recipient since deleted: the next run tries again
            inject(ZIBRI_DI_TOKENS.LOGGER).warn(
                `The recurring invoice ${recurringInvoice.id} could not create the draft of the period from `
                + `${period.start.toISOString().slice(0, 10)}: ${error instanceof Error ? error.message : String(error)}`
            );
            return undefined;
        }
        if (recurringInvoice.creates === 'draft') {
            return draft;
        }
        try {
            return await this.writingService.issue(draft.id);
        }
        catch (error) {
            // such as an invoice the books cannot post: the draft stays, for a person to issue
            inject(ZIBRI_DI_TOKENS.LOGGER).warn(
                `The recurring invoice ${recurringInvoice.id} created the draft ${draft.number}, which could not be issued: `
                + `${error instanceof Error ? error.message : String(error)}`
            );
            return draft;
        }
    }

    /**
     * Resolves the service the recipients are known by.
     * @returns The service.
     * @throws A NoProviderError without one.
     */
    private resolveRecipientService(): InvoiceRecipientServiceInterface {
        const service: InvoiceRecipientServiceInterface | undefined = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE);
        if (service == undefined) {
            throw new NoProviderError(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE, []);
        }
        return service;
    }

    /**
     * Validates that a recurring invoice can create what it is set to: issued invoices are mailed, which needs the
     * template of the mail.
     * @param outcome - What it creates.
     * @throws A NoProviderError for issued invoices without an `INVOICE_EMAIL_TEMPLATE`.
     */
    private validateOutcome(outcome: RecurringInvoice['creates']): void {
        if (outcome === 'issued' && inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_EMAIL_TEMPLATE) == undefined) {
            throw new NoProviderError(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_EMAIL_TEMPLATE, []);
        }
    }
}
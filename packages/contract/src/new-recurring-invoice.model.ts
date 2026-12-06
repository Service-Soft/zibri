import { type InvoiceItemModel } from './invoice-item.model';
import { type RecurrenceModel } from './recurrence.model';
import { type RecurringInvoiceBillingTiming } from './recurring-invoice-billing-timing.model';
import { type RecurringInvoiceOutcome } from './recurring-invoice-outcome.model';

/**
 * A recurring invoice to a recipient, as `POST /recurring-invoices` of the recurring invoices routes takes it. Each
 * period between two days of its recurrence is billed by an invoice of its items, stating the period.
 */
export type NewRecurringInvoiceModel = {
    /**
     * The id the application keeps the recipient by, such as of its customer.
     */
    recipientId: string,
    /**
     * What each invoice charges for.
     */
    items: InvoiceItemModel[],
    /**
     * The currency of the invoices, such as `EUR`.
     */
    currency: string,
    /**
     * The paragraphs before the items.
     */
    textBeforeItems: string[],
    /**
     * The paragraphs after the items.
     */
    textAfterItems: string[],
    /**
     * The days the periods start on.
     */
    recurrence: RecurrenceModel,
    /**
     * The first day a period may start on, such as `2026-01-01`.
     */
    startsOn: string,
    /**
     * The time zone the days are counted in, such as `Europe/Berlin`.
     */
    timezone: string,
    /**
     * The days after the day of an invoice it is due.
     */
    daysToPay: number,
    /**
     * Whether a period is billed on its first day or on the day after its last.
     */
    billedIn: RecurringInvoiceBillingTiming,
    /**
     * Whether a draft is created or an invoice issued and mailed.
     */
    creates: RecurringInvoiceOutcome
};
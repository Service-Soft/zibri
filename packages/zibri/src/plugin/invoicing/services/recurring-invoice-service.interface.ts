import { type Invoice } from '../models/invoice.model';
import { type NewRecurringInvoice } from '../models/new-recurring-invoice.model';
import { type RecurringInvoiceChange } from '../models/recurring-invoice-change.model';
import { type RecurringInvoice } from '../models/recurring-invoice.model';

/**
 * Writes the recurring invoices of the active tenant, and bills their periods once they are due.
 */
export interface RecurringInvoiceServiceInterface {
    /**
     * Finds the recurring invoices, of one recipient or of every one.
     * @param recipientId - The id of the recipient, or undefined for every one.
     * @returns The recurring invoices, the latest started first.
     */
    findRecurringInvoices: (recipientId: string | undefined) => Promise<RecurringInvoice[]>,
    /**
     * Finds a recurring invoice.
     * @param id - Its id.
     * @returns The recurring invoice.
     * @throws A NotFoundError for one the tenant does not have.
     */
    findRecurringInvoice: (id: string) => Promise<RecurringInvoice>,
    /**
     * Creates a recurring invoice, active from today: a period billed before today is not billed.
     * @param data - The recurring invoice.
     * @returns The recurring invoice.
     * @throws A BadRequestError for a recurrence that does not fit, a NotFoundError for a recipient the invoice
     * recipient service does not know, and a NoProviderError for one issuing without an `INVOICE_EMAIL_TEMPLATE`.
     */
    createRecurringInvoice: (data: NewRecurringInvoice) => Promise<RecurringInvoice>,
    /**
     * Changes a recurring invoice. A change of its recurrence, start or time zone, and its resuming, start it again
     * from today.
     * @param id - Its id.
     * @param change - What changes.
     * @returns The recurring invoice.
     */
    updateRecurringInvoice: (id: string, change: RecurringInvoiceChange) => Promise<RecurringInvoice>,
    /**
     * Deletes a recurring invoice. The invoices it created stay.
     * @param id - Its id.
     */
    deleteRecurringInvoice: (id: string) => Promise<void>,
    /**
     * Bills the periods of the recurring invoices of the active tenant that are due and not billed: a draft for each,
     * issued and mailed for one that issues. A draft that fails to issue stays a draft, and a period whose draft
     * cannot be created is billed by the next run. Called once a day by the `RecurringInvoiceCronJob`.
     * @param now - The moment the days are counted from.
     * @returns The invoices created.
     */
    createDueInvoices: (now: Date) => Promise<Invoice[]>
}
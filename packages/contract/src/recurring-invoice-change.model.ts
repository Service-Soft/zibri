import { type NewRecurringInvoiceModel } from './new-recurring-invoice.model';

/**
 * What changes a recurring invoice: `PATCH /recurring-invoices/:id`. Its recipient stays: a recurring invoice to
 * another recipient is a new one. `paused` pauses it, or resumes it from the day it is resumed.
 */
export type RecurringInvoiceChangeModel = Partial<Omit<NewRecurringInvoiceModel, 'recipientId'>> & {
    /**
     * Whether it is paused.
     */
    paused?: boolean
};
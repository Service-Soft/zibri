import { type NewRecurringInvoiceModel } from './new-recurring-invoice.model';

/**
 * A recurring invoice, as the recurring invoices routes answer it.
 */
export type RecurringInvoiceModel = NewRecurringInvoiceModel & {
    /**
     * Its id.
     */
    id: string,
    /**
     * The tenant it bills for.
     */
    tenantId: string,
    /**
     * When it was paused, or null while it runs.
     */
    pausedAt?: string | null,
    /**
     * The day it was started or last resumed on. A period billed before it is not billed.
     */
    activeFrom: string
};
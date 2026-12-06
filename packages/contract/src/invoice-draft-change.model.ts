import { type NewInvoiceDraftModel } from './new-invoice-draft.model';

/**
 * A change of a draft, as `PATCH /invoicing/invoices/:id` of the drafts routes takes it. Each property is unchanged
 * when absent. Its recipient stays.
 */
export type InvoiceDraftChangeModel = Partial<Omit<NewInvoiceDraftModel, 'recipientId'>>;
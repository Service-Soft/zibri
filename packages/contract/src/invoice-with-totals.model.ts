import { type InvoiceTotalsModel } from './invoice-totals.model';
import { type InvoiceModel } from './invoice.model';

/**
 * An invoice or a credit note with what it totals, as `GET /invoices` and `GET /invoices/:id` answer it.
 */
export type InvoiceWithTotalsModel = InvoiceModel & {
    /**
     * What the invoice totals, computed as it is read.
     */
    totals: InvoiceTotalsModel
};
import { type InvoiceAddressModel } from './invoice-address.model';
import { type InvoiceItemModel } from './invoice-item.model';
import { type InvoicePerformancePeriodModel } from './invoice-performance-period.model';

/**
 * A draft of an invoice to a recipient, as `POST /invoicing/invoices` of the drafts routes takes it. It is numbered
 * `TEMP` until it is issued.
 */
export type NewInvoiceDraftModel = {
    /**
     * The id the application keeps the recipient by, such as of its customer.
     */
    recipientId: string,
    /**
     * The address the invoice states. The one of the recipient when absent.
     */
    customerAddressData?: InvoiceAddressModel,
    /**
     * What the invoice charges for.
     */
    items: InvoiceItemModel[],
    /**
     * The day of the invoice.
     */
    date: Date,
    /**
     * When the items were or will be done.
     */
    performanceDate: Date,
    /**
     * The period the items were or will be done in, stated instead of the `performanceDate`. None when absent.
     */
    performancePeriod?: InvoicePerformancePeriodModel | null,
    /**
     * When the invoice is due.
     */
    dueDate: Date,
    /**
     * The paragraphs before the items.
     */
    textBeforeItems: string[],
    /**
     * The paragraphs after the items.
     */
    textAfterItems: string[],
    /**
     * The currency of the invoice, such as `EUR`.
     */
    currency: string
};
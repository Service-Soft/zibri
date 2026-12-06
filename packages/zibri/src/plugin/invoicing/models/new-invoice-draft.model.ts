import { Property } from '../../../entity/decorators/property.decorator';
import { type CurrencyCode, currencyCodeEnum } from '../../../localization/models/currency-code.model';
import { InvoiceAddress } from './invoice-address.model';
import { InvoiceItem } from './invoice-item.model';
import { InvoicePerformancePeriod } from './invoice-performance-period.model';

/**
 * A draft of an invoice to a recipient, as `POST /invoices` of the `InvoiceDraftsController` and `createDraft` of the
 * invoice writing service take it. It is numbered `TEMP` until it is issued.
 */
export class NewInvoiceDraft {
    /**
     * The id the application keeps the recipient by, such as of its customer, which the number is drawn for.
     */
    @Property.string()
    recipientId!: string;

    /**
     * The address the invoice states. The one the invoice recipient service resolves for the recipient when absent.
     */
    @Property.object({ cls: () => InvoiceAddress, required: false })
    customerAddressData?: InvoiceAddress;

    /**
     * What the invoice charges for.
     */
    @Property.array({ items: { type: 'object', cls: () => InvoiceItem } })
    items!: InvoiceItem[];

    /**
     * The day of the invoice.
     */
    @Property.date()
    date!: Date;

    /**
     * When the items were or will be done.
     */
    @Property.date()
    performanceDate!: Date;

    /**
     * The period the items were or will be done in, stated instead of the `performanceDate`. None when absent.
     */
    @Property.object({ cls: () => InvoicePerformancePeriod, required: false })
    performancePeriod?: InvoicePerformancePeriod | null;

    /**
     * When the invoice is due.
     */
    @Property.date()
    dueDate!: Date;

    /**
     * The paragraphs before the items.
     */
    @Property.array({ items: { type: 'string' } })
    textBeforeItems!: string[];

    /**
     * The paragraphs after the items.
     */
    @Property.array({ items: { type: 'string' } })
    textAfterItems!: string[];

    /**
     * The currency of the invoice, such as `EUR`.
     */
    @Property.string({ enum: currencyCodeEnum })
    currency!: CurrencyCode;
}
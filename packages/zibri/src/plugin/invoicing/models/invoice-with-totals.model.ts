import { Property } from '../../../entity/decorators/property.decorator';
import { IntersectionClass } from '../../../entity/intersection-class.model';
import { InvoiceTotals } from './invoice-totals.model';
import { Invoice } from './invoice.model';

/**
 * The totals of an invoice, which the routes reading it add to it.
 */
class InvoiceTotalsOfInvoice {
    /**
     * What the invoice totals.
     */
    @Property.object({ cls: () => InvoiceTotals })
    totals!: InvoiceTotals;
}

/**
 * An invoice or a credit note with what it totals, as `GET /invoices` and `GET /invoices/:id` of the
 * `InvoicingController` answer it. The totals are computed as it is read, and never stored.
 */
export class InvoiceWithTotals extends IntersectionClass(Invoice, InvoiceTotalsOfInvoice) {}
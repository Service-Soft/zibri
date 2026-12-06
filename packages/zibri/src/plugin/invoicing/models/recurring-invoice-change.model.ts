import { Property } from '../../../entity/decorators/property.decorator';
import { OmitClass } from '../../../entity/omit-class.model';
import { PartialClass } from '../../../entity/partial-class.model';
import { NewRecurringInvoice } from './new-recurring-invoice.model';

/**
 * What changes a recurring invoice, as `PATCH /recurring-invoices/:id` takes it. Its recipient stays: a recurring
 * invoice to another recipient is a new one.
 */
export class RecurringInvoiceChange extends PartialClass(OmitClass(NewRecurringInvoice, ['recipientId'])) {
    /**
     * Pauses it, `true`, or resumes it, `false`. A period due while it was paused is not billed.
     */
    @Property.boolean({ required: false })
    paused?: boolean;
}
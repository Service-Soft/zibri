import { OmitClass } from '../../../entity/omit-class.model';
import { PartialClass } from '../../../entity/partial-class.model';
import { NewInvoiceDraft } from './new-invoice-draft.model';

/**
 * A change of a draft, as `PATCH /invoices/:id` of the `InvoiceDraftsController` and `updateDraft` of the invoice
 * writing service take it. Each property is unchanged when absent. Its recipient stays, as its number is drawn for it.
 */
export class InvoiceDraftChange extends PartialClass(OmitClass(NewInvoiceDraft, ['recipientId'])) {}
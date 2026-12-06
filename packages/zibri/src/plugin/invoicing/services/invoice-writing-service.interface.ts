import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { type InvoiceDraftChange } from '../models/invoice-draft-change.model';
import { type Invoice } from '../models/invoice.model';
import { type NewInvoiceDraft } from '../models/new-invoice-draft.model';

/**
 * Writes the invoices of the active tenant: drafts, issued with their final number and mailed, cancelled by a credit
 * note mailed the same way, and mailed again. Every mail is queued in the transaction of what it sends, so no
 * recipient gets an invoice that was not issued, and none issued goes unsent.
 */
export interface InvoiceWritingServiceInterface {
    /**
     * Creates a draft, numbered `TEMP`, with the address of its recipient unless it names one.
     * @param data - The draft.
     * @param transaction - The transaction to write in, if any.
     * @returns The draft.
     * @throws A NotFoundError for a recipient the tenant does not have.
     */
    createDraft: (data: NewInvoiceDraft, transaction?: Transaction) => Promise<Invoice>,
    /**
     * Changes a draft.
     * @param id - The id of the draft.
     * @param data - What changes.
     * @returns The draft.
     * @throws A ConflictError for an invoice that is issued.
     */
    updateDraft: (id: string, data: InvoiceDraftChange) => Promise<Invoice>,
    /**
     * Deletes a draft.
     * @param id - The id of the draft.
     * @throws A ConflictError for an invoice that is issued, which is cancelled instead.
     */
    deleteDraft: (id: string) => Promise<void>,
    /**
     * Issues a draft: draws its final number, which posts and archives it, and mails it to its recipient.
     * @param id - The id of the draft.
     * @param transaction - The transaction to issue it in, or none for one of its own.
     * @returns The invoice issued.
     * @throws A ConflictError for an invoice issued already, or a draft naming no recipient.
     */
    issue: (id: string, transaction?: Transaction) => Promise<Invoice>,
    /**
     * Cancels an issued invoice with a credit note of all of it, and mails the credit note to its recipient.
     * @param id - The id of the invoice.
     * @returns The credit note.
     * @throws A ConflictError for a draft, a credit note, an invoice cancelled already or one naming no recipient.
     */
    cancel: (id: string) => Promise<Invoice>,
    /**
     * Mails an issued invoice or credit note to its recipient again, such as when the first mail got lost.
     * @param id - The id of the invoice.
     * @throws A ConflictError for a draft, or an invoice naming no recipient.
     */
    resendMail: (id: string) => Promise<void>
}
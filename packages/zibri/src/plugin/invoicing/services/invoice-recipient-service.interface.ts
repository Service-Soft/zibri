import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { type InvoiceAddress } from '../models/invoice-address.model';

/**
 * Knows the recipients of the invoices of the application, such as its customers, by the `recipientId` of an invoice:
 * the address a new draft states, and where its mails go. Provided by the application.
 */
export interface InvoiceRecipientServiceInterface {
    /**
     * Resolves the address an invoice to a recipient states, as the recipient is now.
     * @param recipientId - The id of the recipient.
     * @param transaction - The transaction to read in, if any.
     * @returns The address.
     * @throws A NotFoundError for a recipient the tenant does not have.
     */
    resolveInvoiceAddress: (recipientId: string, transaction?: Transaction) => Promise<InvoiceAddress>,
    /**
     * Resolves where the mails sending the invoices of a recipient go, as the recipient is now.
     * @param recipientId - The id of the recipient.
     * @param transaction - The transaction to read in, if any.
     * @returns The addresses, at least one.
     * @throws A NotFoundError for a recipient the tenant does not have.
     */
    resolveEmailRecipients: (recipientId: string, transaction?: Transaction) => Promise<string[]>,
    /**
     * Resolves the name of the folder of a recipient the invoice mirror writes `{recipient}` of a path as, such as the
     * name of a customer. Without it, the mirror names the company or the person of the address of the invoice.
     * @param recipientId - The id of the recipient.
     * @param transaction - The transaction to read in, if any.
     * @returns The name of the folder.
     * @throws A NotFoundError for a recipient the tenant does not have.
     */
    resolveFolderName?: (recipientId: string, transaction?: Transaction) => Promise<string>
}
import { type RepositoryTransaction } from '../../../data-source/transaction/repository-transaction.type';
import { type ImportedInvoiceNumber } from '../models/imported-invoice-number.model';
import { InvoiceAddress } from '../models/invoice-address.model';

/**
 * Handles generating unique and consecutive numbers for invoices.
 */
export interface InvoiceNumberServiceInterface<AddressData extends InvoiceAddress> {
    /**
     * Generates a new invoice number.
     * @param recipientId - The id of the recipient of the invoice.
     * @param invoiceAddress - The address data of the recipient of the invoice.
     * @param transaction - An optional transaction from outside to make sure any changes only apply when the transaction is committed.
     * @param nameAbbreviation - An optional name abbreviation if you don't want to generate one.
     * @returns A promise of the new invoice number.
     * @throws A ConflictError when the abbreviation belongs to another recipient.
     */
    generateInvoiceNumber: (
        recipientId: string,
        invoiceAddress: AddressData,
        transaction?: RepositoryTransaction,
        nameAbbreviation?: string
    ) => string | Promise<string>,
    /**
     * Generates a temporary invoice number with the prefix "TEMP".
     * This does not increase the number of invoices which can be helpful if you create an invoice that might not be sent out.
     * @param recipientId - The id of the recipient of the invoice.
     * @param invoiceAddress - The address data of the customer.
     * @param nameAbbreviation - An optional name abbreviation if you don't want to generate one.
     * @returns A promise of the new temporary invoice number.
     */
    generateTemporaryInvoiceNumber: (
        recipientId: string,
        invoiceAddress: InvoiceAddress,
        nameAbbreviation?: string
    ) => string | Promise<string>,
    /**
     * Generates the number of a credit note, in the credit note number format of the company.
     * Required by the invoice cancellation service.
     * @param invoiceNumber - The number of the invoice the credit note corrects.
     * @param transaction - An optional transaction from outside to make sure any changes only apply when the transaction is committed.
     * @returns A promise of the new credit note number.
     */
    // TODO 4.0: required
    generateCreditNoteNumber?: (
        invoiceNumber: string,
        transaction?: RepositoryTransaction
    ) => string | Promise<string>,
    /**
     * Records the number of an invoice issued before the application kept it, so that the counter it was drawn
     * from continues after it: a number of the format the company numbers in now raises its counter to at least its
     * own, one of another format changes nothing. Called by `importIssuedInvoice` of the invoice document service.
     * @param invoice - The number, type and recipient of the invoice.
     * @param transaction - The transaction the invoice is imported in.
     * @throws A BadRequestError when the number continues the counter of a recipient, and the invoice names none.
     */
    // TODO 4.0: required
    recordImportedNumber?: (invoice: ImportedInvoiceNumber, transaction: RepositoryTransaction) => Promise<void>,
    /**
     * Suggests a name abbreviation for a recipient: the first letters and digits of a company name,
     * or the first letters of first and last name. Two recipients can get the same suggestion.
     * @param invoiceAddress - The address data of the recipient.
     * @returns The abbreviation.
     */
    getSuggestedNameAbbreviation: (invoiceAddress: AddressData) => string
}
import { type RepositoryTransaction } from '../../../data-source/transaction/repository-transaction.type';
import { Invoice } from '../models/invoice.model';

/**
 * Something handed every invoice a write issues, however the repository got to it, such as the bookkeeping plugin
 * booking them or the invoice mirror copying them. Registered with the variant `INVOICE_POSTING_DI_VARIANT`.
 */
// TODO 4.0: rename to IssuedInvoiceObserverInterface, along with INVOICE_POSTING_DI_VARIANT and postIssuedInvoices, as
// not every one of them books the invoices
export interface InvoicePostingInterface {
    /**
     * Posts the invoices and credit notes a write issues, before the write is made and in its transaction, so that
     * one rolled back, or failing, posts nothing. A write issuing an invoice without a transaction runs in one
     * started for it. What it throws refuses the write.
     * @param invoices - The invoices as they are once written, each of its own tenant.
     * @param transaction - The transaction of the write.
     */
    postIssuedInvoices: (invoices: Invoice[], transaction: RepositoryTransaction) => Promise<void>
}
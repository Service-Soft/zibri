import { type InvoiceMirrorInput } from '../models/invoice-mirror-input.model';
import { type InvoiceMirror } from '../models/invoice-mirror.model';
import { type InvoicePostingInterface } from './invoice-posting.interface';

/**
 * Keeps where the pdfs of the issued invoices of a tenant are mirrored to, and mirrors the pdf of each invoice as it is
 * issued, as one of the postings of the invoicing plugin. Replaceable through
 * `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_MIRROR_SERVICE`.
 */
export interface InvoiceMirrorServiceInterface extends InvoicePostingInterface {
    /**
     * Finds where the active tenant mirrors its invoices to.
     * @returns The invoice mirror, or undefined while the tenant mirrors none.
     */
    findInvoiceMirror: () => Promise<InvoiceMirror | undefined>,
    /**
     * Sets where the active tenant mirrors the invoices it issues from now on to.
     * @param input - The connection, the folder and the paths.
     * @returns The invoice mirror.
     * @throws A BadRequestError for a path that is no template of a file, or a folder the server has no folder at, a
     * NotFoundError for a connection the tenant does not have, and the error of the WebDAV client for a server that
     * refuses the folder or cannot be reached.
     */
    saveInvoiceMirror: (input: InvoiceMirrorInput) => Promise<InvoiceMirror>,
    /**
     * Stops mirroring the invoices of the active tenant. What was mirrored stays in the folder.
     */
    deleteInvoiceMirror: () => Promise<void>
}
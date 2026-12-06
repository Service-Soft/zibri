import { type InvoiceMirrorInputModel } from './invoice-mirror-input.model';

/**
 * Where the pdfs of the issued invoices of a tenant are mirrored to, as the route of the invoice mirror answers it.
 */
export type InvoiceMirrorModel = InvoiceMirrorInputModel & {
    /**
     * Its id.
     */
    id: string,
    /**
     * The tenant whose invoices it mirrors.
     */
    tenantId: string
};
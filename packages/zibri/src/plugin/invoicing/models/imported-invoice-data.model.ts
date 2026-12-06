import { type OmitStrict } from '../../../types/omit-strict.type';
import { type Invoice } from './invoice.model';

/**
 * An invoice issued before the application kept it, such as with another program, as `importIssuedInvoice` of the
 * invoice document service takes it: issued, with its final number.
 */
export type ImportedInvoiceData = OmitStrict<Invoice, 'id' | 'tenantId' | 'issuedAt'> & {
    /**
     * When it was issued.
     */
    issuedAt: Date
};
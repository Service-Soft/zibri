import { type Invoice } from './invoice.model';

/**
 * What the invoice number service reads of an invoice issued before the application kept it, whose number the
 * counters continue after.
 */
export type ImportedInvoiceNumber = Pick<Invoice, 'number' | 'type' | 'recipientId'>;
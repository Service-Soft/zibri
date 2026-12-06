import { type RecurringInvoiceOutcome } from 'zibri-contract';

// from zibri-contract, so that a frontend offers the same choices
// eslint-disable-next-line jsdoc/require-jsdoc
export { RECURRING_INVOICE_OUTCOMES, type RecurringInvoiceOutcome } from 'zibri-contract';

/**
 * The values of {@link RecurringInvoiceOutcome}, by name.
 */
export const RECURRING_INVOICE_OUTCOME_VALUES: Record<RecurringInvoiceOutcome, RecurringInvoiceOutcome> = {
    draft: 'draft',
    issued: 'issued'
};
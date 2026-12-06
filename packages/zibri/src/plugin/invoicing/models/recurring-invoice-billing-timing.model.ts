import { type RecurringInvoiceBillingTiming } from 'zibri-contract';

// from zibri-contract, so that a frontend offers the same choices
// eslint-disable-next-line jsdoc/require-jsdoc
export { RECURRING_INVOICE_BILLING_TIMINGS, type RecurringInvoiceBillingTiming } from 'zibri-contract';

/**
 * The values of {@link RecurringInvoiceBillingTiming}, by name.
 */
export const RECURRING_INVOICE_BILLING_TIMING_VALUES: Record<RecurringInvoiceBillingTiming, RecurringInvoiceBillingTiming> = {
    advance: 'advance',
    arrears: 'arrears'
};
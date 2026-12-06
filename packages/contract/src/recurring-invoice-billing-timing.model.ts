/**
 * When a recurring invoice bills a period: in `advance` on its first day, in `arrears` on the day after its last.
 */
// eslint-disable-next-line typescript/typedef
export const RECURRING_INVOICE_BILLING_TIMINGS = ['advance', 'arrears'] as const;

/**
 * One of {@link RECURRING_INVOICE_BILLING_TIMINGS}.
 */
export type RecurringInvoiceBillingTiming = typeof RECURRING_INVOICE_BILLING_TIMINGS[number];
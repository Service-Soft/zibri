/**
 * What a recurring invoice creates when a period is due: a `draft`, which a person issues, or an invoice that is
 * `issued` and mailed at once.
 */
// eslint-disable-next-line typescript/typedef
export const RECURRING_INVOICE_OUTCOMES = ['draft', 'issued'] as const;

/**
 * One of {@link RECURRING_INVOICE_OUTCOMES}.
 */
export type RecurringInvoiceOutcome = typeof RECURRING_INVOICE_OUTCOMES[number];
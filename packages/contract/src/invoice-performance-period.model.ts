/**
 * The period the items of an invoice were or will be done in, such as the month a monthly invoice is for: the
 * Leistungszeitraum of § 14 UStG, and the invoicing period of EN 16931 (BG-14).
 */
export type InvoicePerformancePeriodModel = {
    /**
     * The first day of the period.
     */
    start: Date,
    /**
     * The last day of the period, on or after its start.
     */
    end: Date
};
/**
 * What an invoice or a credit note totals, as the routes reading it answer it: decimal strings, such as `"119.5"`,
 * positive for a credit note as well.
 */
export type InvoiceTotalsModel = {
    /**
     * The total of the items before tax.
     */
    totalBeforeTax: string,
    /**
     * The tax.
     */
    totalTax: string,
    /**
     * The total after tax.
     */
    totalAfterTax: string
};
import { $t, type TranslationToken } from '../../../localization/translate.function';
import { type InvoicingOptions } from './invoicing-options.model';

/**
 * A text of the invoicing options printed on an invoice pdf, which the plugin translates unless the application sets it.
 */
export type InvoiceTextKey = keyof Pick<
    InvoicingOptions,
    | 'phoneLabel'
    | 'emailLabel'
    | 'headline'
    | 'creditNoteHeadline'
    | 'selfBilledHeadline'
    | 'selfBilledCreditNoteHeadline'
    | 'invoiceNumberLabel'
    | 'creditNoteNumberLabel'
    | 'selfBilledNumberLabel'
    | 'supplierTaxNumberLabel'
    | 'supplierVatNumberLabel'
    | 'invoiceNumberNotice'
    | 'precedingInvoiceLabel'
    | 'dateLabel'
    | 'performanceDateLabel'
    | 'performancePeriodLabel'
    | 'dueDateLabel'
    | 'itemNameLabel'
    | 'totalLabel'
    | 'totalBeforeTaxLabel'
    | 'totalAfterTaxLabel'
    | 'taxLabel'
    | 'taxNumberLabel'
    | 'ceoLabel'
    | 'itemAmountLabel'
    | 'itemSinglePriceLabel'
    | 'itemTotalPriceLabel'
    | 'bankDetailsLabel'
    | 'ibanLabel'
    | 'bicLabel'
>;

/**
 * The texts an invoice pdf prints unless the invoicing options set them, in English, and translated into the locale
 * the pdf is rendered in.
 */
export const INVOICE_DEFAULT_TEXTS: Readonly<Record<InvoiceTextKey, TranslationToken>> = {
    phoneLabel: $t`Phone`,
    emailLabel: $t`E-Mail`,
    headline: $t`Invoice`,
    creditNoteHeadline: $t`Credit note`,
    selfBilledHeadline: $t`Self-billed invoice`,
    selfBilledCreditNoteHeadline: $t`Self-billed credit note`,
    invoiceNumberLabel: $t`Invoice-No.`,
    creditNoteNumberLabel: $t`Credit note no.`,
    selfBilledNumberLabel: $t`Self-billed invoice no.`,
    supplierTaxNumberLabel: $t`Tax number of the supplier:`,
    supplierVatNumberLabel: $t`VAT ID of the supplier:`,
    invoiceNumberNotice: $t`Please specify when making payments and invoicing!`,
    precedingInvoiceLabel: $t`Preceding invoice`,
    dateLabel: $t`Date`,
    performanceDateLabel: $t`Date of performance`,
    performancePeriodLabel: $t`Period of performance`,
    dueDateLabel: $t`Due date`,
    itemNameLabel: $t`Name`,
    totalLabel: $t`Total`,
    totalBeforeTaxLabel: $t`Total (excl. tax)`,
    totalAfterTaxLabel: $t`Total (incl. tax)`,
    taxLabel: $t`VAT`,
    taxNumberLabel: $t`Tax number:`,
    ceoLabel: $t`CEO:`,
    itemAmountLabel: $t`Quantity`,
    itemSinglePriceLabel: $t`Price`,
    itemTotalPriceLabel: $t`Total`,
    bankDetailsLabel: $t`Bank details:`,
    ibanLabel: $t`IBAN:`,
    bicLabel: $t`BIC/SWIFT:`
};
import { type Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';

import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../invoicing.tokens';
import { type CompanyInfo } from '../models/company-info.model';
import { type InvoiceDocument } from '../models/invoice-document.model';
import { type Invoice } from '../models/invoice.model';
import { type InvoicingOptions } from '../models/invoicing-options.model';

/**
 * Resolves the pdf of an issued invoice: the one archived at its issue, read in the transaction that archived it, or
 * one rendered in the locale of the archive and the time zone of the company, as the routes render one.
 * @param invoice - The invoice, issued.
 * @param company - The company of its tenant.
 * @param transaction - The transaction it was issued in, if any.
 * @returns The pdf.
 */
export async function resolveIssuedInvoicePdf(
    invoice: Invoice,
    company: CompanyInfo,
    transaction: Transaction | undefined
): Promise<Buffer> {
    const archived: InvoiceDocument | undefined = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE)
        .findDocument(invoice.id, transaction);
    if (archived != undefined) {
        return await inject(ZIBRI_DI_TOKENS.FILE_SERVICE).read(archived.pdf, transaction);
    }
    const options: InvoicingOptions = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS);
    const rendered: Readable = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE).resolvePdf(
        invoice,
        options.archive?.locale ?? inject(ZIBRI_DI_TOKENS.LOCALIZE_SERVICE).resolveSupportedLocale(undefined),
        company.timezone,
        undefined,
        undefined
    );
    return await buffer(rendered);
}
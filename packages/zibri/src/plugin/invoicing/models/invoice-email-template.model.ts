import { TsxEmailComponent } from '../../../tsx/tsx-email-component.model';
import { type CompanyInfo } from './company-info.model';
import { type Invoice } from './invoice.model';

/**
 * Properties of the mail sending an issued invoice or credit note.
 */
export type InvoiceEmailTemplateProps = {
    /**
     * The invoice or credit note, issued. A credit note names the invoice it corrects in `precedingInvoices`.
     */
    invoice: Invoice,
    /**
     * The company of the tenant of the invoice, which sends it.
     */
    company: CompanyInfo
};

/**
 * Definition for the template of the mail sending an issued invoice or credit note, its pdf attached.
 */
export type InvoiceEmailTemplate = TsxEmailComponent<InvoiceEmailTemplateProps>;
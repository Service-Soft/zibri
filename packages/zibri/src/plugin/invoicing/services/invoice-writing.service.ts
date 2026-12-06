import { Repository } from '../../../data-source/repository/repository';
import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { Injectable } from '../../../di/decorators/injectable.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { NoProviderError } from '../../../di/errors/no-provider.error';
import { inject } from '../../../di/inject.function';
import { ConflictError } from '../../../error-handling/errors/conflict.error';
import { runInLocale } from '../../../localization/run-in-locale.function';
import { $ts } from '../../../localization/translate.function';
import { TsxUtilities } from '../../../tsx/tsx.utilities';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../invoicing.tokens';
import { type CompanyInfo } from '../models/company-info.model';
import { type InvoiceAddress } from '../models/invoice-address.model';
import { type InvoiceDraftChange } from '../models/invoice-draft-change.model';
import { type InvoiceEmailTemplate } from '../models/invoice-email-template.model';
import { InvoiceType } from '../models/invoice-type.enum';
import { Invoice } from '../models/invoice.model';
import { type InvoicingOptions } from '../models/invoicing-options.model';
import { type NewInvoiceDraft } from '../models/new-invoice-draft.model';
import { type InvoiceCancellationServiceInterface } from './invoice-cancellation-service.interface';
import { type InvoiceRecipientServiceInterface } from './invoice-recipient-service.interface';
import { type InvoiceWritingServiceInterface } from './invoice-writing-service.interface';
import { resolveIssuedInvoicePdf } from './resolve-issued-invoice-pdf.function';

/**
 * Writes the invoices of the active tenant: drafts, issued with their final number and mailed with their pdf, cancelled
 * by a credit note mailed the same way, and mailed again. Replaceable through
 * `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_WRITING_SERVICE`.
 */
@Injectable()
export class InvoiceWritingService implements InvoiceWritingServiceInterface {
    /**
     * The repository of the invoices.
     * @returns The repository.
     */
    // read when used, as the routes read them, so that an application not writing invoices needs none of it
    protected get invoiceRepository(): Repository<Invoice> {
        return inject(repositoryTokenFor(Invoice));
    }

    /**
     * The service the application knows the recipients of its invoices by.
     * @returns The service.
     * @throws A NoProviderError without one.
     */
    protected get recipientService(): InvoiceRecipientServiceInterface {
        const service: InvoiceRecipientServiceInterface | undefined = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE);
        if (service == undefined) {
            throw new NoProviderError(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE, []);
        }
        return service;
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async createDraft(data: NewInvoiceDraft, transaction?: Transaction): Promise<Invoice> {
        const address: InvoiceAddress = data.customerAddressData
            ?? await this.recipientService.resolveInvoiceAddress(data.recipientId, transaction);
        const number: string = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_NUMBER_SERVICE)
            .generateTemporaryInvoiceNumber(data.recipientId, address);
        return await this.invoiceRepository.create(
            { ...data, customerAddressData: address, number, issuedAt: null },
            { transaction }
        );
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async updateDraft(id: string, data: InvoiceDraftChange): Promise<Invoice> {
        return await this.invoiceRepository.dataSource.runInTransaction(async transaction => {
            await this.findDraft(id, transaction);
            return await this.invoiceRepository.updateById(id, data, { transaction });
        }, { maxAttempts: 3 });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async deleteDraft(id: string): Promise<void> {
        await this.invoiceRepository.dataSource.runInTransaction(async transaction => {
            await this.findDraft(id, transaction);
            await this.invoiceRepository.deleteById(id, { transaction });
        }, { maxAttempts: 3 });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async issue(id: string, transaction?: Transaction): Promise<Invoice> {
        // once in a transaction of its own: a retry would draw another number
        return transaction == undefined
            ? await this.invoiceRepository.dataSource.runInTransaction(async t => await this.issueIn(id, t), { maxAttempts: 1 })
            : await this.issueIn(id, transaction);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async cancel(id: string): Promise<Invoice> {
        return await this.invoiceRepository.dataSource.runInTransaction(async transaction => {
            const invoice: Invoice = await this.invoiceRepository.findById(id, { transaction });
            this.resolveRecipientId(invoice);
            const cancellations: InvoiceCancellationServiceInterface<Invoice>
                = inject<InvoiceCancellationServiceInterface<Invoice>>(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CANCELLATION_SERVICE);
            const creditNote: Invoice = await cancellations.cancelInvoice(id, {}, transaction);
            await this.queueEmail(creditNote, transaction);
            return creditNote;
        }, { maxAttempts: 1 });
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async resendMail(id: string): Promise<void> {
        const invoice: Invoice = await this.invoiceRepository.findById(id);
        if (invoice.issuedAt == undefined) {
            throw new ConflictError($ts`The invoice ${invoice.number} is a draft, which is issued rather than sent.`);
        }
        await this.queueEmail(invoice, undefined);
    }

    /**
     * Issues a draft in a transaction.
     * @param id - The id of the draft.
     * @param transaction - The transaction.
     * @returns The invoice issued.
     */
    protected async issueIn(id: string, transaction: Transaction): Promise<Invoice> {
        const draft: Invoice = await this.invoiceRepository.findById(id, { transaction });
        if (draft.issuedAt != undefined) {
            throw new ConflictError($ts`The invoice ${draft.number} is issued already.`);
        }
        const recipientId: string = this.resolveRecipientId(draft);
        const number: string = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_NUMBER_SERVICE)
            .generateInvoiceNumber(recipientId, draft.customerAddressData, transaction);
        const issued: Invoice = await this.invoiceRepository.updateById(id, { number, issuedAt: new Date() }, { transaction });
        await this.queueEmail(issued, transaction);
        return issued;
    }

    /**
     * Queues the mail sending an issued invoice or credit note to its recipient, with its pdf attached: the one archived
     * at its issue, or else rendered as the routes render it.
     * @param invoice - The invoice or credit note, issued.
     * @param transaction - The transaction it was issued in, which the mail is queued in, or none for one issued before.
     * @throws A NoProviderError without an `INVOICE_EMAIL_TEMPLATE`.
     */
    protected async queueEmail(invoice: Invoice, transaction: Transaction | undefined): Promise<void> {
        const template: InvoiceEmailTemplate | undefined = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_EMAIL_TEMPLATE);
        if (template == undefined) {
            throw new NoProviderError(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_EMAIL_TEMPLATE, []);
        }
        const options: InvoicingOptions = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS);
        const company: CompanyInfo = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE)
            .resolveCompanyInfo(invoice.tenantId);
        const recipients: string[] = await this.recipientService.resolveEmailRecipients(this.resolveRecipientId(invoice), transaction);
        const pdf: Buffer = await this.resolvePdf(invoice, company, transaction);
        const correctedNumber: string | undefined = invoice.type === InvoiceType.CREDIT_NOTE
            ? invoice.precedingInvoices?.[0]?.number
            : undefined;
        // in the language of the company, the default locale, which the invoice is written in, whoever issued it
        await runInLocale(undefined, async () => await inject(ZIBRI_DI_TOKENS.EMAIL_SERVICE).queue(
            {
                recipients,
                bcc: options.email?.bcc,
                replyTo: options.email?.replyTo,
                subject: correctedNumber == undefined
                    ? $ts`Invoice ${invoice.number}`
                    : $ts`Credit note ${invoice.number} for invoice ${correctedNumber}`,
                html: TsxUtilities.renderEmail(template, { invoice, company }),
                attachments: [{ filename: `${invoice.number}.pdf`, base64Content: pdf.toString('base64') }]
            },
            transaction
        ));
    }

    /**
     * Resolves the pdf of an issued invoice: the one archived at its issue, read in the transaction that archived it, or
     * one rendered in the locale of the archive and the time zone of the company, as the routes render one.
     * @param invoice - The invoice, issued.
     * @param company - The company of its tenant.
     * @param transaction - The transaction it was issued in, if any.
     * @returns The pdf.
     */
    protected async resolvePdf(invoice: Invoice, company: CompanyInfo, transaction: Transaction | undefined): Promise<Buffer> {
        return await resolveIssuedInvoicePdf(invoice, company, transaction);
    }

    /**
     * Finds a draft.
     * @param id - Its id.
     * @param transaction - The transaction to read in.
     * @returns The draft.
     * @throws A ConflictError for an invoice that is issued.
     */
    protected async findDraft(id: string, transaction: Transaction): Promise<Invoice> {
        const invoice: Invoice = await this.invoiceRepository.findById(id, { transaction });
        if (invoice.issuedAt != undefined) {
            throw new ConflictError($ts`The invoice ${invoice.number} is issued, which is cancelled rather than changed.`);
        }
        return invoice;
    }

    /**
     * Resolves the recipient an invoice names, which it is numbered and mailed for.
     * @param invoice - The invoice.
     * @returns Its recipientId.
     * @throws A ConflictError for one naming none, such as one imported from another program.
     */
    protected resolveRecipientId(invoice: Invoice): string {
        if (invoice.recipientId == undefined) {
            throw new ConflictError($ts`The invoice ${invoice.number} names no recipient to send it to.`);
        }
        return invoice.recipientId;
    }
}
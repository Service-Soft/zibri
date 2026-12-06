import { ZibriApplication } from '../../application/application';
import { ArchiveUtilities } from '../../archive/archive.utilities';
import { KEPT_ROW_CHECK_DI_VARIANT } from '../../backup/kept-row-check.interface';
import { CronJob } from '../../cron/cron-job.model';
import { Repository } from '../../data-source/repository/repository';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { DiContainer } from '../../di/di-container';
import { NoProviderError } from '../../di/errors/no-provider.error';
import { inject } from '../../di/inject.function';
import { DiProvider } from '../../di/models/di-provider.model';
import { DiTokenProviderRecord, providersFromTokenRecord } from '../../di/models/di-token.model';
import { DiVariants } from '../../di/models/di-variant.model';
import { InternalError } from '../../error-handling/internal-error.model';
import { FileRecord } from '../../file/file-record.model';
import { FileMirrorRequest } from '../../file-mirror/file-mirror-request.model';
import { MirroredFile } from '../../file-mirror/mirrored-file.model';
import { Newable } from '../../types/newable.type';
import { validateEntitiesRegistered } from '../../utilities/validate-entities-registered.function';
import { validateTokensRegistered } from '../../utilities/validate-tokens-registered.function';
import { TenantWebDavConnection } from '../../web-dav/tenant-web-dav-connection.model';
import { ZibriPlugin } from '../plugin.model';
import { InvoiceWriteObserver } from './invoice.write-observer';
import { INVOICE_POSTING_DI_VARIANT, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from './invoicing.tokens';
import { type InvoiceArchiveOptions } from './models/invoice-archive-options.model';
import { INVOICE_DEFAULT_TEXTS } from './models/invoice-default-texts.model';
import { InvoiceDocument } from './models/invoice-document.model';
import { InvoiceMirror } from './models/invoice-mirror.model';
import { InvoiceRecipientAbbreviation } from './models/invoice-recipient-abbreviation.model';
import { Invoice } from './models/invoice.model';
import { InvoicingOptionsInput } from './models/invoicing-options-input.model';
import { InvoicingOptions } from './models/invoicing-options.model';
import { NumberInvoices } from './models/number-invoices.model';
import { RecurringInvoiceOccurrence } from './models/recurring-invoice-occurrence.model';
import { RecurringInvoice } from './models/recurring-invoice.model';
import { RecurringInvoiceCronJob } from './recurring-invoice.cron-job';
import { PeppolConformanceService } from './services/conformance/en16931/peppol-conformance.service';
import { XRechnungConformanceService } from './services/conformance/en16931/x-rechnung-conformance.service';
import { ZugferdConformanceService } from './services/conformance/en16931/zugferd-conformance.service';
import { InvoiceCalcService } from './services/invoice-calc.service';
import { InvoiceCancellationService } from './services/invoice-cancellation.service';
import { InvoiceDocumentService } from './services/invoice-document.service';
import { InvoiceMirrorUsageFinder } from './services/invoice-mirror-usage-finder.service';
import { InvoiceMirrorService } from './services/invoice-mirror.service';
import { InvoiceNumberFormatUtilities } from './services/invoice-number-format.utilities';
import { InvoiceNumberService } from './services/invoice-number.service';
import { InvoicePaymentService } from './services/invoice-payment.service';
import { InvoicePdfService } from './services/invoice-pdf.service';
import { InvoiceWritingService } from './services/invoice-writing.service';
import { InvoiceService } from './services/invoice.service';
import { RecurringInvoiceService } from './services/recurring-invoice.service';

/**
 * Plugin that includes everything for handling invoices. With the `archive` of its options, it archives the pdf and
 * the electronic invoice of each invoice and credit note as it is issued.
 */
export class ZibriInvoicingPlugin extends ZibriPlugin {
    private readonly defaultDiProviders: DiTokenProviderRecord<typeof ZIBRI_INVOICING_PLUGIN_DI_TOKENS> = {
        INVOICE_NUMBER_SERVICE: { useClass: InvoiceNumberService },
        INVOICE_PDF_SERVICE: { useClass: InvoicePdfService },
        INVOICE_CALC_SERVICE: { useClass: InvoiceCalcService },
        INVOICE_CANCELLATION_SERVICE: { useClass: InvoiceCancellationService },
        INVOICE_PAYMENT_SERVICE: { useClass: InvoicePaymentService },
        INVOICE_CONFORMANCE_SERVICES: {
            useFactory: () => [inject(XRechnungConformanceService), inject(PeppolConformanceService), inject(ZugferdConformanceService)]
        },
        // the company issuing the invoices differs per tenant, and there is no sensible default for it
        COMPANY_INFO_SERVICE: {
            useFactory: () => {
                throw new NoProviderError(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE, []);
            }
        },
        OPTIONS_INPUT: { useFactory: () => ({}) },
        OPTIONS: {
            useFactory: () => {
                const input: InvoicingOptionsInput = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT);
                const separator: string = input.separator ?? '-';
                const res: InvoicingOptions = {
                    pageSize: 'A4',
                    font: 'Roboto',
                    footerFontSize: 10,
                    images: undefined,
                    phoneLabel: INVOICE_DEFAULT_TEXTS.phoneLabel.source,
                    emailLabel: INVOICE_DEFAULT_TEXTS.emailLabel.source,
                    headline: INVOICE_DEFAULT_TEXTS.headline.source,
                    creditNoteHeadline: INVOICE_DEFAULT_TEXTS.creditNoteHeadline.source,
                    selfBilledHeadline: INVOICE_DEFAULT_TEXTS.selfBilledHeadline.source,
                    selfBilledCreditNoteHeadline: INVOICE_DEFAULT_TEXTS.selfBilledCreditNoteHeadline.source,
                    headlineFontSize: 20,
                    invoiceNumberLabel: INVOICE_DEFAULT_TEXTS.invoiceNumberLabel.source,
                    creditNoteNumberLabel: INVOICE_DEFAULT_TEXTS.creditNoteNumberLabel.source,
                    selfBilledNumberLabel: INVOICE_DEFAULT_TEXTS.selfBilledNumberLabel.source,
                    supplierTaxNumberLabel: INVOICE_DEFAULT_TEXTS.supplierTaxNumberLabel.source,
                    supplierVatNumberLabel: INVOICE_DEFAULT_TEXTS.supplierVatNumberLabel.source,
                    invoiceNumberNotice: INVOICE_DEFAULT_TEXTS.invoiceNumberNotice.source,
                    precedingInvoiceLabel: INVOICE_DEFAULT_TEXTS.precedingInvoiceLabel.source,
                    dateLabel: INVOICE_DEFAULT_TEXTS.dateLabel.source,
                    performanceDateLabel: INVOICE_DEFAULT_TEXTS.performanceDateLabel.source,
                    showPerformanceDate: false,
                    performancePeriodLabel: INVOICE_DEFAULT_TEXTS.performancePeriodLabel.source,
                    showDueDate: true,
                    dueDateLabel: INVOICE_DEFAULT_TEXTS.dueDateLabel.source,
                    tableFontSize: 12,
                    itemNameLabel: INVOICE_DEFAULT_TEXTS.itemNameLabel.source,
                    totalLabel: INVOICE_DEFAULT_TEXTS.totalLabel.source,
                    totalBeforeTaxLabel: INVOICE_DEFAULT_TEXTS.totalBeforeTaxLabel.source,
                    totalAfterTaxLabel: INVOICE_DEFAULT_TEXTS.totalAfterTaxLabel.source,
                    taxLabel: INVOICE_DEFAULT_TEXTS.taxLabel.source,
                    taxNumberLabel: INVOICE_DEFAULT_TEXTS.taxNumberLabel.source,
                    ceoLabel: INVOICE_DEFAULT_TEXTS.ceoLabel.source,
                    itemAmountLabel: INVOICE_DEFAULT_TEXTS.itemAmountLabel.source,
                    itemSinglePriceLabel: INVOICE_DEFAULT_TEXTS.itemSinglePriceLabel.source,
                    itemTotalPriceLabel: INVOICE_DEFAULT_TEXTS.itemTotalPriceLabel.source,
                    bankDetailsLabel: INVOICE_DEFAULT_TEXTS.bankDetailsLabel.source,
                    ibanLabel: INVOICE_DEFAULT_TEXTS.ibanLabel.source,
                    bicLabel: INVOICE_DEFAULT_TEXTS.bicLabel.source,
                    // the numbers of before numberFormat, so that the counters stored then go on counting
                    numberFormat: `{year}${separator}{recipient}${separator}{counter}`,
                    creditNoteNumberFormat: '{invoice}-C{counter}',
                    numberOfDigits: 4,
                    creditNoteNumberOfDigits: 1,
                    separator,
                    numberCompanyAbbreviationCharacters: 6,
                    numberPrivateCustomerAbbreviationCharacters: 3,
                    issuedInvoicesReadOnly: false,
                    xRechnungPdfFormat: 'attachment',
                    ...input,
                    // 8 years: § 147 AO keeps the documents behind the books that long, the invoices sent among
                    // them, since the Bürokratieentlastungsgesetz IV of 2025
                    archive: input.archive == undefined ? undefined : { retention: { years: 8 }, ...input.archive }
                };
                return res;
            }
        },
        INVOICE_DOCUMENT_SERVICE: { useClass: InvoiceDocumentService },
        INVOICE_SERVICE: { useClass: InvoiceService },
        KEPT_ROW_CHECK: {
            useFactory: () => inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE),
            variants: [KEPT_ROW_CHECK_DI_VARIANT]
        },
        // no store without an archive: every token is provided, so that a plugin's tokens are checked alike, and only
        // a declared InvoiceDocument reads the name, which the check of the file stores refuses as not registered,
        // with this name in its message
        INVOICE_WRITING_SERVICE: { useClass: InvoiceWritingService },
        // what only writing invoices needs, which an application provides once it does, and the writing asks for
        INVOICE_RECIPIENT_SERVICE: { useFactory: () => undefined },
        INVOICE_EMAIL_TEMPLATE: { useFactory: () => undefined },
        RECURRING_INVOICE_SERVICE: { useClass: RecurringInvoiceService },
        INVOICE_MIRROR_SERVICE: { useClass: InvoiceMirrorService },
        // registered whether or not InvoiceMirror is declared, as providers are: without it, there is no posting, so
        // that an application without a mirror neither handles issued invoices nor needs their issuedAt. The
        // repositories are registered before the write observer reads the postings, in beforeAppInit
        INVOICE_MIRROR_ISSUED_INVOICES: {
            useFactory: () => DiContainer.getInstance().isRegistered(repositoryTokenFor(InvoiceMirror))
                ? inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_MIRROR_SERVICE)
                : undefined,
            variants: [INVOICE_POSTING_DI_VARIANT]
        },
        INVOICE_MIRROR_USAGE_FINDER: { useClass: InvoiceMirrorUsageFinder, variants: [DiVariants.WEB_DAV_CONNECTION_USAGE_FINDER] },
        DOCUMENT_FILE_STORE: {
            useFactory: () => inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS).archive?.store
                ?? 'none, as the invoicing options name no archive'
        }
    };

    override providers: DiProvider<unknown>[] = providersFromTokenRecord(ZIBRI_INVOICING_PLUGIN_DI_TOKENS, this.defaultDiProviders);

    override additionalLifecycleServices: Newable<unknown>[] = [InvoiceWriteObserver];

    // idle while the data source declares no RecurringInvoice
    override cronJobs: Newable<CronJob>[] = [RecurringInvoiceCronJob];

    // eslint-disable-next-line jsdoc/require-jsdoc
    validate(app: ZibriApplication): void {
        validateEntitiesRegistered(this.constructor.name, app, Invoice, NumberInvoices, InvoiceRecipientAbbreviation);
        validateTokensRegistered(this.constructor.name, ZIBRI_INVOICING_PLUGIN_DI_TOKENS);
        const options: InvoicingOptions = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS);
        InvoiceNumberFormatUtilities.validateInvoiceFormat(
            InvoiceNumberFormatUtilities.getInvoiceFormat(options),
            'numberFormat of the invoicing options'
        );
        InvoiceNumberFormatUtilities.validateCreditNoteFormat(
            InvoiceNumberFormatUtilities.getCreditNoteFormat(options),
            'creditNoteNumberFormat of the invoicing options'
        );
        this.validateArchive(app, options.archive);
        this.validateRecurringInvoices(app);
        this.validateInvoiceMirror(app);
    }

    /**
     * Validates that the invoice mirror, once declared, can mirror: with the entities of the file mirror, and with the
     * files it queues and the invoice mirror itself in the data source of `Invoice`, which they are read and written in
     * the transaction of an issue of.
     * @param app - The application.
     * @throws An InternalError for an invoice mirror that could not mirror.
     */
    private validateInvoiceMirror(app: ZibriApplication): void {
        if (!DiContainer.getInstance().isRegistered(repositoryTokenFor(InvoiceMirror))) {
            return;
        }
        validateEntitiesRegistered(this.constructor.name, app, MirroredFile, FileMirrorRequest, TenantWebDavConnection);
        const invoices: Repository<Invoice> = inject(repositoryTokenFor(Invoice));
        for (const entity of [InvoiceMirror, FileMirrorRequest]) {
            if (inject(repositoryTokenFor(entity)).dataSource !== invoices.dataSource) {
                throw new InternalError(`${this.constructor.name} needs Invoice and ${entity.name} in the same data source.`);
            }
        }
    }

    /**
     * Validates that recurring invoices, once declared, can be billed: with their occurrences in the data source of
     * `Invoice`, which a draft and the period it bills are written in one transaction of, and with the service the
     * recipients of their drafts are known by.
     * @param app - The application.
     * @throws An InternalError or a NoProviderError for recurring invoices that could not be billed.
     */
    private validateRecurringInvoices(app: ZibriApplication): void {
        if (!DiContainer.getInstance().isRegistered(repositoryTokenFor(RecurringInvoice))) {
            return;
        }
        validateEntitiesRegistered(this.constructor.name, app, RecurringInvoiceOccurrence);
        const invoices: Repository<Invoice> = inject(repositoryTokenFor(Invoice));
        for (const entity of [RecurringInvoice, RecurringInvoiceOccurrence]) {
            if (inject(repositoryTokenFor(entity)).dataSource !== invoices.dataSource) {
                throw new InternalError(`${this.constructor.name} needs Invoice and ${entity.name} in the same data source.`);
            }
        }
        if (inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE) == undefined) {
            throw new NoProviderError(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE, []);
        }
    }

    /**
     * Validates that the documents of issued invoices are archived either completely or not at all: with `archive`,
     * `InvoiceDocument` is declared in the data source of `Invoice`, which it is written in the transaction of. The
     * store it names is checked with the file properties of every entity, which refuses a declared `InvoiceDocument`
     * without `archive` as well.
     * @param app - The application.
     * @param archive - The archive of the options.
     * @throws An InternalError for an archive only half configured.
     */
    private validateArchive(app: ZibriApplication, archive: InvoiceArchiveOptions | undefined): void {
        if (archive == undefined) {
            return;
        }
        validateEntitiesRegistered(this.constructor.name, app, InvoiceDocument, FileRecord);
        ArchiveUtilities.validateRetention(archive.retention);
        const invoices: Repository<Invoice> = inject(repositoryTokenFor(Invoice));
        const documents: Repository<InvoiceDocument> = inject(repositoryTokenFor(InvoiceDocument));
        if (invoices.dataSource !== documents.dataSource) {
            throw new InternalError(`${this.constructor.name} needs Invoice and InvoiceDocument in the same data source.`);
        }
    }
}
---
keywords: [invoices, invoicing, billing, invoice pdf, bills, credit note, cancellation, stornorechnung, invoice number format, gobd, archive, retention, § 147 ao, zugferd, e-invoice]
---

# Issuing invoices
`ZibriInvoicingPlugin` generates invoices, with invoice numbering, tax calculation and PDF rendering, conforming to EN 16931, ZUGFeRD, XRechnung and Peppol. An issued invoice is corrected by a credit note: a document that references the invoice and credits all of it or a part. What of an invoice is paid comes from a payment source, such as the bank plugin.

## Key exports
| Export | Kind | Purpose |
|---|---|---|
| `ZibriInvoicingPlugin` | class | The plugin for invoice numbering, tax calculation and PDF rendering |
| `InvoicingController` | class | The routes of the invoices and their documents, below the path of your controller extending it, see [reading invoices through the routes](#reading-invoices-through-the-routes) |
| `InvoiceDraftsController` | class | The routes writing the invoices: drafts, issuing, cancelling and mailing again, see [writing invoices through the routes](#writing-invoices-through-the-routes) |
| `InvoiceWritingServiceInterface`, `InvoiceWritingService` | interface, class | Writes the drafts, issues them, cancels issued invoices and mails them, as the routes of `InvoiceDraftsController` do. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_WRITING_SERVICE` |
| `RecurringInvoicesController` | class | The routes of the recurring invoices, see [recurring invoices](#recurring-invoices) |
| `RecurringInvoice`, `RecurringInvoiceOccurrence` | entity, entity | An invoice that recurs, billing each period of its recurrence, and a period it billed with the invoice that billed it. Stored by `ZibriInvoicingPlugin` when your data source declares them |
| `NewRecurringInvoice`, `RecurringInvoiceChange` | class, class | What `POST /recurring-invoices` takes, and what `PATCH /recurring-invoices/:id` takes, `paused` included |
| `RecurringInvoiceBillingTiming`, `RECURRING_INVOICE_BILLING_TIMINGS`, `RECURRING_INVOICE_BILLING_TIMING_VALUES` | type, constant, constant | Whether a period is billed in `advance` on its first day, or in `arrears` on the day after its last, the list of both, and both by name |
| `RecurringInvoiceOutcome`, `RECURRING_INVOICE_OUTCOMES`, `RECURRING_INVOICE_OUTCOME_VALUES` | type, constant, constant | Whether a period is billed by a `draft` or by an invoice that is `issued` and mailed, the list of both, and both by name |
| `RecurringInvoiceServiceInterface`, `RecurringInvoiceService` | interface, class | Writes the recurring invoices and bills their periods once due. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.RECURRING_INVOICE_SERVICE` |
| `RecurringInvoiceCronJob` | class | Bills the due periods of all recurring invoices once a day. Registered for you |
| `InvoiceMirrorController` | class | The routes of where the pdfs of the issued invoices are mirrored to, see [mirroring issued invoices](#mirroring-issued-invoices) |
| `InvoiceMirror`, `InvoiceMirrorInput` | entity, class | Where the pdfs of the issued invoices of a [tenant](../glossary.md#tenant) are mirrored to, one per tenant, and what `PUT /` takes. Stored by `ZibriInvoicingPlugin` when your data source declares it |
| `InvoiceMirrorServiceInterface`, `InvoiceMirrorService` | interface, class | Keeps the invoice mirror of a tenant, and hands the pdf of each invoice it issues to the file mirror. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_MIRROR_SERVICE` |
| `InvoiceMirrorUsageFinder` | class | Keeps a connection the invoice mirror writes through from being deleted. Registered for you |
| `resolveIssuedInvoicePdf` | function | The pdf of an issued invoice, the one archived at its issue, as it is mailed and mirrored |
| `NewInvoiceDraft`, `InvoiceDraftChange` | class, class | What `POST /invoices` takes, and what `PATCH /invoices/:id` takes, all of it optional but the recipient, which a draft keeps |
| `InvoiceRecipientServiceInterface` | interface | What the service under `INVOICE_RECIPIENT_SERVICE` answers: the address and the mail addresses of the recipient of an invoice, such as a customer of your application |
| `InvoiceEmailTemplate`, `InvoiceEmailTemplateProps` | type, type | The tsx template of the mail sending an issued invoice or credit note, under `INVOICE_EMAIL_TEMPLATE`, and what it takes: the `invoice` and the `company` |
| `InvoiceEmailOptions` | type | `email` of the options: who gets a copy of each mail, `bcc`, and where an answer goes, `replyTo` |
| `ZIBRI_INVOICING_PLUGIN_DI_TOKENS` | DI token | The tokens of the plugin, see [configuring the plugin](#configuring-the-plugin) |
| `CompanyInfoServiceInterface`, `CompanyInfo` | interface, type | What the service under `COMPANY_INFO_SERVICE` answers: the company a [tenant](../glossary.md#tenant) issues its invoices as |
| `InvoicingOptionsInput`, `InvoicingOptions` | type, type | The labels, font, font sizes, page size and numbering format of the invoices, via `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT`. Defaults to the labels of the plugin in the locale of the pdf, Roboto, A4 and four digit numbers |
| `INVOICE_DEFAULT_TEXTS`, `InvoiceTextKey` | constant, type | The labels, headlines and notice a pdf prints unless the options set them, as translation tokens, and their keys in the options, see [setting it up](#setting-it-up) |
| `InvoiceNumberServiceInterface`, `InvoiceNumberService` | interface, class | Gives each invoice and credit note a unique, consecutive number. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_NUMBER_SERVICE` |
| `NumberingContext` | type | The company issuing an invoice and the moment it is numbered at, which `resolveNumberingContext` of a class extending `InvoiceNumberService` answers |
| `InvoiceCancellationServiceInterface`, `InvoiceCancellationService` | interface, class | Cancels an invoice, or credits a part of it, with a credit note. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CANCELLATION_SERVICE` |
| `InvoiceCalcServiceInterface`, `InvoiceCalcService` | interface, class | Calculates the amounts of an invoice. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CALC_SERVICE` |
| `InvoiceServiceInterface`, `InvoiceService`, `InvoiceFilter` | interface, class, type | Finds a page of the invoices with `findInvoices`, by a `search`, their `recipientId`, whether they are `issued`, their `type` and whether they are `open`. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_SERVICE` |
| `InvoicePaymentServiceInterface`, `InvoicePaymentService` | interface, class | Resolves what of an invoice is paid and what is open, see [reading what of an invoice is paid](#reading-what-of-an-invoice-is-paid). Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PAYMENT_SERVICE` |
| `InvoicePaymentState`, `InvoicePaymentStatus` | type, enum | What `resolvePaymentState` answers: the `total`, what is `credited`, `paid` and `open`, and the `status`, `OPEN`, `PARTLY_PAID`, `PAID` or `CREDITED` |
| `InvoicePaymentSourceInterface`, `INVOICE_PAYMENT_SOURCE_DI_VARIANT` | interface, constant | Something that knows what was paid of invoices, such as the bank plugin, and the variant its provider is registered with |
| `InvoicePostingInterface`, `INVOICE_POSTING_DI_VARIANT` | interface, constant | Something handed the invoices a write issues, such as the bookkeeping plugin booking them or the invoice mirror copying them, and the variant its provider is registered with, see [booking issued invoices](#booking-issued-invoices) |
| `InvoicePdfServiceInterface`, `InvoicePdfService` | interface, class | Renders the pdf of an invoice. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PDF_SERVICE` |
| `InvoiceDocumentServiceInterface`, `InvoiceDocumentService` | interface, class | Archives the documents of each invoice as it is issued, and answers the archived documents of an issued invoice and rendered ones of a draft, see [archiving issued invoices](#archiving-issued-invoices). Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE` |
| `InvoiceDocument`, `InvoiceDocumentCreateData` | entity, type | The pdf and the electronic invoice of an issued invoice or credit note, archived at its issue. And what creates one. Archived by `ZibriInvoicingPlugin` with `archive` |
| `GermanTaxNumberUtilities` | class | `resolvePrinted` prints a German tax number in the 13 digit format of ELSTER in the form of its state, such as `340/5749/5554`, see [setting it up](#setting-it-up). Exported by `zibri` |
| `InvoiceWithTotals`, `InvoiceTotals` | class, class | An invoice with what it totals, its `totalBeforeTax`, `totalTax` and `totalAfterTax`, as the routes reading it answer it: computed by the calc service as it is read, positive for a credit note as well, and never stored. See [reading invoices through the routes](#reading-invoices-through-the-routes) |
| `ImportedInvoiceNumber` | type | The number, type and recipient of an invoice imported, as `recordImportedNumber` of the number service takes them, see [importing invoices issued elsewhere](#importing-invoices-issued-elsewhere) |
| `ImportedInvoiceData` | type | An invoice sent before the application kept it, as `importIssuedInvoice` takes it: an invoice without its id and tenant, with when it was issued, see [importing invoices issued elsewhere](#importing-invoices-issued-elsewhere) |
| `InvoiceArchiveOptions`, `InvoiceArchiveOptionsInput` | type, type | The `store`, `locale`, `resolveConformance` and `retention` of `archive` of the options, and what `archive` takes |
| `InvoiceConformanceServiceInterface`, `InvoiceConformance` | interface, type | Writes an invoice pdf as an electronic invoice of one standard, named such as `'x-rechnung'`, `'peppol'`, `'zugferd'` or a name of your own. Replaceable through `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CONFORMANCE_SERVICES` |
| `XRechnungConformanceService`, `PeppolConformanceService`, `ZugferdConformanceService` | class, class, class | Write XRechnung, Peppol and ZUGFeRD invoices. Registered for you |
| `EN16931ConformanceService`, `EN16931DocumentContextId`, `FacturXConformanceLevel` | class, type, type | Base class for a standard built on EN 16931, the document context ids it states, and the ZUGFeRD profile its pdf is written in, `'EN 16931'` or `'XRECHNUNG'` |
| `XRechnungPdfFormat` | type | How the pdf of an XRechnung carries its xml, `'attachment'` or `'zugferd'`, as `xRechnungPdfFormat` of the options takes it. Defaults to `'attachment'` |
| `Invoice`, `NumberInvoices`, `InvoiceRecipientAbbreviation` | entity | An invoice or credit note, how many numbers a tenant drew in a number scope, and the name abbreviation a recipient's invoice numbers carry. Stored by `ZibriInvoicingPlugin` |
| `InvoiceType`, `InvoiceReference` | enum, class | Whether an invoice is an invoice or a credit note, and the number and date of an invoice another one references |
| `CreditNoteData` | type | What a credit note states besides its items: its date, due date, performance date and texts |
| `InvoiceNumberFormatUtilities`, `InvoiceNumberToken` | class, type | Checks and renders a number format, and the tokens one can name, such as `{year}` and `{counter}` |
| `InvoicePerformancePeriod` | class | The period the items of an invoice were done in, such as a month, see [invoicing a period](#invoicing-a-period) |
| `InvoiceAddress`, `ElectronicAddress` | class, class | The address an invoice goes to, of a private customer or a company, and the address a party receives electronic invoices at, such as its Peppol participant id |
| `InvoiceItem`, `AmountUnit` | class, class | An item of an invoice, and the unit of its amount, with a display name such as "Hours" and a code such as `HUR` |
| `Vat`, `VatCategoryCode` | class, type | The tax of an item: its rate in percent and its category code, such as `S` for the standard rate or `AE` for reverse charge |
| `ZIBRI_INVOICING_PERMISSIONS`, `ZibriInvoicingPermissions` | constant, constant | The tenant permission of the routes, to spread into yours, and the same by name |
| `provideInvoicingMcpTools`, `INVOICING_MCP_TOOLS`, `findInvoicesTool`, `getInvoiceTool` | function, constant, constant, constant | Provides the MCP tools of the plugin, and the tools, see [working with an AI assistant](#working-with-an-ai-assistant) |
| `AssistantInvoice`, `FindInvoicesInput`, `FoundInvoices`, `InvoiceIdInput` | class | What the MCP tools take and answer |
| `ZIBRI_INVOICING_PLATFORM_PERMISSIONS`, `ZibriInvoicingPlatformPermissions` | constant, constant | The platform permission of the routes, for the invoices of every tenant, and the same by name |

`zibri-contract` has the models of the routes for your frontend: `InvoiceModel`, `InvoiceWithTotalsModel` and `InvoiceTotalsModel` with `InvoiceItemModel`, `InvoicePerformancePeriodModel`, `InvoiceAddressModel`, `ElectronicAddressModel`, `AmountUnitModel`, `VatModel` and `InvoiceReferenceModel`, `InvoiceQueryModel` for the query of `GET /invoices`, `NewInvoiceDraftModel` and `InvoiceDraftChangeModel` for the bodies of `POST /invoices` and `PATCH /invoices/:id`, `RecurringInvoiceModel`, `NewRecurringInvoiceModel`, `RecurringInvoiceChangeModel`, `RecurringInvoiceBillingTiming` and `RecurringInvoiceOutcome` for the recurring invoices, `InvoiceMirrorModel` and `InvoiceMirrorInputModel` for the invoice mirror, `InvoiceType` and the permissions.

## Setting it up
Add `new ZibriInvoicingPlugin()` to the `plugins` of your application, see [registering a plugin](../application/plugin.md#registering-a-plugin), and `Invoice`, `NumberInvoices` and `InvoiceRecipientAbbreviation` to the `entities` of your data source. You import the names of the plugin from `zibri/plugin/invoicing`.

Each [tenant](../data/tenancy.md) issues its own invoices: an invoice belongs to the tenant it is created in, and each tenant numbers its invoices on its own. Tell the plugin which company a tenant issues them as, with its address, tax number, bank details and logo, through a service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE`. The service is required:

```ts
// src/services/company-info.service.ts
import { inject, Repository, repositoryTokenFor } from 'zibri';
import { CompanyInfo, CompanyInfoServiceInterface } from 'zibri/plugin/invoicing';

import { TenantSettings } from '../models/tenant-settings.model';

export class CompanyInfoService implements CompanyInfoServiceInterface {
    async resolveCompanyInfo(tenantId: string): Promise<CompanyInfo> {
        const settings: Repository<TenantSettings> = inject(repositoryTokenFor(TenantSettings));
        return (await settings.findOne({ where: { tenantId }, acrossTenants: true })).companyInfo;
    }
}
```

```ts
// src/providers.ts
import { defineProvider } from 'zibri';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

import { CompanyInfoService } from './services/company-info.service';

defineProvider({ token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE, useClass: CompanyInfoService });
```

The `taxNumber` of the company is printed as it is given. A German one kept in the 13 digit format of ELSTER, as the [E-Bilanz](./e-bilanz.md) takes it, is printed in the form of its state by `GermanTaxNumberUtilities.resolvePrinted` of `zibri`, such as `5340057495554` as `340/5749/5554`, which refuses a number in another format with a `400`.

The pdf and the electronic invoice of an invoice name the company of the invoice's own tenant. Labels, font sizes and the numbering format are the same for every tenant, and go into `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT`. A label, headline or notice the options leave out is printed in the locale the pdf is rendered in, such as `Rechnungs-Nr.` for `invoiceNumberLabel` in `de` and `Invoice-No.` in `en-US`, as Zibri ships its texts translated, see [localization](../templates/localization.md). One the options set is printed as it is set, in every locale. A tenant can number in a format of its own, see [numbering per tenant](#numbering-per-tenant).

## Calculating the amounts
The amounts of an invoice are calculated the way EN 16931 calculates them, in its pdf and its electronic invoice alike. Each item's total is rounded to the minor units of the invoice's currency, which `getCurrencyMinorUnits` of the [localize service](../templates/localization.md#formatting) gives, half away from zero. The tax of each tax group is the group's total times its rate, rounded once, and the tax of the invoice is the sum of its groups. An invoice totalling less than 0 before tax is refused: a credit is stated by a [credit note](#cancelling-an-invoice). So is an electronic invoice in a currency with more than two minor units, which EN 16931 cannot state. A credit within an invoice is an item with a negative price.

## Invoicing a period
An invoice states when its items were done: the day of `performanceDate`, or a `performancePeriod` of a `start` and an `end`, such as the month a monthly invoice is for. The Leistungszeitraum German invoices state is such a period. An invoice with a period states it instead of the day: its pdf as `performancePeriodLabel` of the options, `Period of performance` by default, and its electronic invoice as its invoicing period (BG-14), without a day of delivery. The pdf states the period whatever `showPerformanceDate` says.

```ts
// src/services/hosting-invoice.service.ts
import { inject, Repository, repositoryTokenFor } from 'zibri';
import { Invoice, InvoiceItem, InvoicePerformancePeriod } from 'zibri/plugin/invoicing';

export async function setHostingPeriod(invoice: Invoice, items: InvoiceItem[]): Promise<Invoice> {
    const invoices: Repository<Invoice> = inject(repositoryTokenFor(Invoice));
    const december: InvoicePerformancePeriod = { start: new Date('2026-12-01T00:00:00+01:00'), end: new Date('2026-12-31T00:00:00+01:00') };
    return await invoices.updateById(invoice.id, { items, performancePeriod: december });
}
```

A period ending before its start is refused with a `400`. `performanceDate` is required until zibri 4, and an invoice of a period gives it any day of the period, such as its end. A credit note states the period of the invoice it corrects, unless its `CreditNoteData` names another one or `null`.

## Choosing the page size
An invoice pdf is A4 by default. `pageSize` of the options sets it for every invoice, and the last argument of `generateInvoicePdf` for one, such as `'LETTER'` for a customer in the United States. It takes every size pdfmake knows, or a width and a height in points:

```ts
// src/services/invoice-delivery.service.ts
import { inject, PdfDocument } from 'zibri';
import { Invoice, InvoicePdfServiceInterface, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export async function renderLetterInvoice(invoice: Invoice): Promise<PdfDocument> {
    const pdfService: InvoicePdfServiceInterface<Invoice> = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PDF_SERVICE);
    return await pdfService.generateInvoicePdf(invoice, 'en-US', 'America/New_York', undefined, 'LETTER');
}
```

## Choosing the font
An invoice pdf is set in Roboto. `font` of the options sets it in a family registered with `ZIBRI_DI_TOKENS.PDF_FONT_OPTIONS`, and a customer's name in a script the font cannot draw is set in its fallbacks, see [setting the fonts](../templates/document.md#setting-the-fonts).

## Showing the logo
The `logo` of `CompanyInfo` is shown in the header of an invoice pdf: a data URL, or the name of an image in `images` of the options. `generateInvoicePdf` works with pdfmake 0.2 and 0.3. With 0.3, an image given by its path or its URL is read only when `ZIBRI_DI_TOKENS.PDF_ACCESS_OPTIONS` allows it, see [reading files and URLs](../templates/document.md#reading-files-and-urls).

## Sending electronic invoices
An electronic invoice names the company and the customer by the address each receives electronic invoices at, `electronicAddress` of `CompanyInfo` and of `InvoiceAddress`: a `scheme` from the Electronic Address Scheme code list, such as `0204` for a Leitweg-ID or `9930` for a German VAT id, and its `value`. An XRechnung names a party without one by its email. A Peppol invoice requires both, and refuses an item whose total, rounded to its currency, is more than 0.02 from its amount times its price, as with a fractional price in a currency without minor units.

A ZUGFeRD invoice, also known as Factur-X, is a pdf a person reads and a machine reads the xml of: a PDF/A-3 carrying the electronic invoice as the alternative of its content, and metadata naming it. The pdf of a `zugferd` invoice is one of profile `EN 16931`, carrying `factur-x.xml`. The pdf of an `x-rechnung` invoice has its xml attached as `invoice.xml`, and is one of profile `XRECHNUNG`, carrying `xrechnung.xml`, with `xRechnungPdfFormat: 'zugferd'` of the options. `xRechnungPdfFormat` is `'attachment'` by default, and `'zugferd'` from zibri 4. The pdf of a `peppol` invoice has its xml attached as `invoice.xml`, as ZUGFeRD has no profile for Peppol. A conformance of your own extending `EN16931ConformanceService` writes a ZUGFeRD pdf with a `facturXConformanceLevel`.

The VAT of an item is stated as its `categoryCode` says. An item of the category `E`, `AE`, `K`, `G` or `O` needs an `exemptionReason`, which the electronic invoice states as the reason the VAT does not apply. An invoice of items outside the scope of VAT, the category `O`, states no rate of its items and no VAT number of the company, and refuses an item of another category or with a `rate` other than 0. Its VAT breakdown states no rate either, except in an `x-rechnung`, which states a rate of 0 there.

An invoice states type code 380, a credit note type code 381, and a self-billed one 389 and 261, see [issuing a self-billed invoice](#issuing-a-self-billed-invoice). The invoice a credit note corrects, in `precedingInvoices`, is stated as its preceding invoice reference. An electronic invoice states one, and refuses an invoice referencing more.

## Numbering invoices
An invoice number is the year, the recipient's name abbreviation and the count of the recipient's invoices that year by default, such as `2026-SIEMEN-0001`. `numberFormat` of the options sets another format, of these tokens and any text between them:

| Token | What it is |
|---|---|
| `{year}` | The year, such as `2026` |
| `{yy}` | The year in two digits, such as `26` |
| `{month}` | The month in two digits, such as `03` |
| `{recipient}` | The name abbreviation of the recipient, such as `SIEMEN` |
| `{counter}` | The count, padded to `numberOfDigits`. Required |

An invoice keeps the id of its recipient as `recipientId`, such as the id of a customer of your application, which its number is drawn for and the invoices of the recipient are found by. A credit note has the `recipientId` of the invoice it corrects. It is optional, null for an invoice of no recipient you keep, such as one imported from another program, and required from zibri 4.

The counter counts on its own for every distinct value of the rest of the format. `{year}-{counter}` counts the invoices of all recipients in a year, `2026-0001` and `2026-0002`, and starts again at `2027-0001`. `INV-{counter}` counts on for good. The year and the month are those of the `timezone` of the company issuing the invoice, so an invoice issued at 00:30 on New Year's Day in Berlin starts the new year for a company in `Europe/Berlin`.

```ts
// src/providers.ts
import { defineProvider } from 'zibri';
import { InvoicingOptionsInput, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

const invoicingOptions: InvoicingOptionsInput = {
    numberFormat: 'INV-{year}-{counter}',
    creditNoteNumberFormat: 'CN-{year}-{counter}',
    creditNoteNumberOfDigits: 4
};

defineProvider({ token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT, useValue: invoicingOptions });
```

| Option | What it is |
|---|---|
| `numberFormat` | The format of invoice numbers. `{year}-{recipient}-{counter}` by default, with `separator` between the parts |
| `creditNoteNumberFormat` | The format of credit note numbers: `{invoice}`, the number of the invoice corrected, `{year}`, `{yy}`, `{month}` and `{counter}`. `{invoice}-C{counter}` by default |
| `numberOfDigits` | The digits the counter of an invoice number is padded to. 4 by default |
| `creditNoteNumberOfDigits` | The digits the counter of a credit note number is padded to. 1 by default |
| `separator` | What separates `TEMP` from a temporary number, and the parts of the default `numberFormat`. `-` by default |

The application refuses to start with a format without `{counter}`, or with a token it does not know, and names the format. A format can change at any time, also within a year: a number drawn in it is unique, and a format rendering the same scope as before goes on with its count.

Each name abbreviation belongs to one recipient, and is kept in `InvoiceRecipientAbbreviation`. A recipient's first invoice numbered in a format with `{recipient}` claims the abbreviation `getSuggestedNameAbbreviation` suggests, the first letters of a company name or of first and last name. When another recipient holds it, `generateInvoiceNumber` answers `409`: pass the recipient another one as `nameAbbreviation`, once, and their invoices are numbered with it from then on.

`generateTemporaryInvoiceNumber` answers the number an invoice would get, with `TEMP-` before it, and draws none: for a draft that may never be sent.

## Numbering per tenant
`numberFormat` and `creditNoteNumberFormat` of the `CompanyInfo` of a tenant set the formats of that tenant, in place of the options. A format of a tenant is checked when a number is drawn in it. `InvoiceNumberFormatUtilities.validateInvoiceFormat` and `validateCreditNoteFormat` check one before you store it:

```ts
// src/services/numbering-settings.service.ts
import { CompanyInfo, InvoiceNumberFormatUtilities } from 'zibri/plugin/invoicing';

export function withNumberFormat(company: CompanyInfo, numberFormat: string): CompanyInfo {
    InvoiceNumberFormatUtilities.validateInvoiceFormat(numberFormat, 'number format of the team');
    return { ...company, numberFormat };
}
```

## Cancelling an invoice
An issued invoice is not changed, it is corrected: a credit note credits all of it or a part, and a new invoice states what is right. `cancelInvoice` of the service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CANCELLATION_SERVICE` creates a credit note of every item of an invoice, and `createCreditNote` one of the items you pass:

```ts
// src/services/invoice-correction.service.ts
import { inject } from 'zibri';
import { Invoice, InvoiceCancellationServiceInterface, InvoiceItem, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export async function cancelInvoice(invoiceId: string): Promise<Invoice> {
    const cancellations: InvoiceCancellationServiceInterface<Invoice> = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CANCELLATION_SERVICE);
    return await cancellations.cancelInvoice(invoiceId);
}

export async function creditHours(invoiceId: string, hours: number): Promise<Invoice> {
    const cancellations: InvoiceCancellationServiceInterface<Invoice> = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CANCELLATION_SERVICE);
    const items: InvoiceItem[] = [{
        name: 'Consulting',
        amount: hours,
        amountUnit: { displayName: 'Hours', code: 'HUR' },
        vat: { categoryCode: 'S', rate: 19 },
        price: 90
    }];
    return await cancellations.createCreditNote(invoiceId, items, { textBeforeItems: ['We credit the hours not worked.'] });
}
```

A credit note is an `Invoice` of `type` `CREDIT_NOTE`, issued when it is created. It states positive amounts, and references the number and date of the invoice in `precedingInvoices`. Its number is the one of the invoice with a counter of its own by default, `2026-SIEMEN-0001-C1` and `2026-SIEMEN-0001-C2`. The customer, the currency and the performance date are those of the invoice. The last argument takes a transaction, which the number of the credit note rolls back with.

A credit note credits at most what of each VAT category and rate of the invoice is not yet credited, before tax. One crediting more, a second cancellation among them, is refused with a `409`, and so is crediting a credit note, or a draft: an invoice without an `issuedAt`, whatever its number.

An invoice a credit note references cannot be changed or deleted, through any write of a repository: the write is refused with a `409` by a [write observer](../data/write-observers.md) of `Invoice`. Deleting its [tenant](../data/tenancy.md#deleting-a-tenant) deletes it.

The pdf of a credit note has the `creditNoteHeadline` of the options as its headline, `Credit note` by default, its number labeled with the `creditNoteNumberLabel`, `Credit note no.` by default, and the reference below it, with the `precedingInvoiceLabel`. It prints its prices and totals negative, as it takes back what its invoice billed, while the credit note keeps them positive, and prints neither a due date nor the `invoiceNumberNotice`, as it is paid back rather than paid.

> [!NOTE]
> "Gutschrift" is a self-billed invoice in German law (§ 14 Abs. 2 UStG), see [issuing a self-billed invoice](#issuing-a-self-billed-invoice). A credit note rendered in `de` is titled "Rechnungskorrektur", and its number labeled "Rechnungskorrektur-Nr.". An application titling it "Stornorechnung" sets `creditNoteHeadline` and `creditNoteNumberLabel`.

## Issuing a self-billed invoice
A self-billed invoice is one the company issues for what it buys of the customer: the customer is the seller, and the company pays them its total. A platform paying its partners, or a charging network paying the owners of its charging points, bills that way. Set `selfBilled` of the `Invoice` to `true`, and give the `InvoiceAddress` of the customer what a seller states:

| Field of `InvoiceAddress` | What it is |
|---|---|
| `vatNumber` | The VAT number of the customer, such as `DE987654321`. It or `taxNumber` is required |
| `taxNumber` | The tax number of the customer. Required for items outside the scope of VAT, the category `O`, which state no VAT number |
| `iban` | The account the company pays the total to. Required |
| `bic` | The BIC of that account |
| `phone` | The phone number of the customer, stated with their email as whom to contact at the seller. An XRechnung requires both |

An electronic invoice of a self-billed invoice states type code 389, and a credit note of one type code 261. It names the customer as the seller, with their `vatNumber` and `taxNumber`, and the company as the buyer, with its VAT number. Its payment instructions name the `iban` and `bic` of the customer. A `peppol` invoice refuses a self-billed invoice, as Peppol BIS Billing has no type code for one and Peppol exchanges them by its Self-Billing BIS. Write it as `zugferd` or `x-rechnung`. An invoice that is not self-billed states the `vatNumber` of the customer as the VAT number of the buyer.

The pdf has its own headline and number label, and states the tax numbers of the customer below the number:

| Option | What it is |
|---|---|
| `selfBilledHeadline` | The headline of a self-billed invoice, such as `Gutschrift`, which German law requires it to state. `Self-billed invoice` by default |
| `selfBilledCreditNoteHeadline` | The headline of a credit note of a self-billed invoice. `Self-billed credit note` by default |
| `selfBilledNumberLabel` | The label of the number of a self-billed invoice. `Self-billed invoice no.` by default. A credit note of one is labeled with `creditNoteNumberLabel` |
| `supplierTaxNumberLabel` | The label of the `taxNumber` of the customer. `Tax number of the supplier:` by default |
| `supplierVatNumberLabel` | The label of the `vatNumber` of the customer. `VAT ID of the supplier:` by default |

A credit note of a self-billed invoice is self-billed as well. What is open of a self-billed invoice is what the company still owes the customer, see [reading what of an invoice is paid](#reading-what-of-an-invoice-is-paid): the bank plugin matches it with money paid, see [matching transactions with invoices](./bank-plugin.md#matching-transactions-with-invoices), and the bookkeeping plugin posts it as a purchase, see [posting invoices and credit notes](./bookkeeping-plugin.md#posting-invoices-and-credit-notes).

## Keeping issued invoices unchanged
With `issuedInvoicesReadOnly` of the options, an invoice whose `issuedAt` is set cannot be changed or deleted. Every write of a repository to it is refused with a `409`, and a credit note corrects it instead. A credit note is issued when it is created. Draft an invoice under a temporary number, and set its final number and `issuedAt` when you send it:

```ts
// src/services/invoice-issuing.service.ts
import { inject, Repository, repositoryTokenFor } from 'zibri';
import { Invoice, InvoiceAddress, InvoiceNumberServiceInterface, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export async function issueInvoice(draft: Invoice, recipientId: string): Promise<Invoice> {
    const numbers: InvoiceNumberServiceInterface<InvoiceAddress> = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_NUMBER_SERVICE);
    const invoices: Repository<Invoice> = inject(repositoryTokenFor(Invoice));
    const number: string = await numbers.generateInvoiceNumber(recipientId, draft.customerAddressData, undefined);
    return await invoices.updateById(draft.id, { number, issuedAt: new Date() });
}
```

`issuedInvoicesReadOnly` is `false` by default, and `true` from zibri 4. An invoice without `issuedAt` stays writable. Deleting the tenant of an issued invoice deletes it.

A final number issues an invoice. A write of a repository leaving an invoice or a credit note with a number that does not start with `TEMP` and the `separator`, and without an `issuedAt`, gives it its `date` as its `issuedAt`, and the invoice is issued by that write like by one naming an `issuedAt`: posted, archived and, with `issuedInvoicesReadOnly`, read only from then on. Creating an invoice with its final number, and giving a draft its final number, both issue it. A write that cannot give an invoice its own `date` is refused with a `409` when it would leave one with a final number and no `issuedAt`: one to every invoice a filter matches, when it matches more than one, an `updateEach` of several invoices that names them by no `id`, and an `upsert` that updates a stored invoice. Name the `issuedAt` in such a write, or write the invoice by its id.

An invoice stored by zibri 3.2 has a final number and no `issuedAt`. On every start, each such invoice of every tenant is given its `date` as its `issuedAt`, without being posted into the books or archived, and without `issuedInvoicesReadOnly` refusing the write: it was issued already.

## Archiving issued invoices
GoBD and § 147 AO want the invoices a company sends kept as they were sent. With `archive` of the options, the pdf of each invoice and credit note is rendered once as it is issued, and kept as an `InvoiceDocument` in the [archive](../data/archive.md), with the xml of its electronic invoice where it has one. Name the [file store](../data/files.md#registering-a-file-store) the documents are kept in, the locale their pdfs are rendered in, and the electronic invoice of each invoice:

```ts
// src/invoice-archive.provider.ts
import { defineProvider, DiProvider } from 'zibri';
import { InvoicingOptionsInput, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export const invoiceArchive: DiProvider<InvoicingOptionsInput> = defineProvider({
    token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT,
    useValue: {
        archive: {
            store: 'invoices',
            locale: 'de',
            resolveConformance: invoice => invoice.customerAddressData.electronicAddress == undefined ? undefined : 'x-rechnung'
        }
    }
});
```

| Option | What it is |
|---|---|
| `store` | The name of the file store the documents are kept in. Required |
| `locale` | The locale the pdf of an issued invoice is rendered in. Required |
| `resolveConformance` | The electronic invoice an invoice is archived as, such as `'x-rechnung'`, or undefined for a pdf alone. Required |
| `retention` | How long each document is kept, in whole `years`, `months` and `days`, counted from the end of the calendar year the invoice was issued in. 8 years by default |

Declare `InvoiceDocument` in the data source of `Invoice`, beside what an [archived entity](../data/archive.md#archiving-a-type-of-document) needs. An application with `archive` and without `InvoiceDocument`, or with `InvoiceDocument` and without `archive`, or naming a store that is not registered, does not start. Without `archive`, nothing is archived.

The pdf is rendered with the pdf service, in the time zone of the `CompanyInfo` of the invoice's tenant, and carries the electronic invoice `resolveConformance` names. Its xml is archived beside it when its conformance service writes one with `generateXml`, as those of EN 16931 do. Both are rendered in the transaction of the write that issues the invoice, before it is written, like [booking issued invoices](#booking-issued-invoices): an invoice whose documents cannot be rendered is not issued, and refused with what rendering failed with, such as an XRechnung without the customer's email. A write that is rolled back keeps no `InvoiceDocument` and no `FileRecord`. The bytes reach the store before the rows, and those of a transaction rolled back are deleted by `FileCleanupCronJob` a day later, see [storing a file in a transaction](../data/files.md#storing-a-file-in-a-transaction).

`resolvePdf` and `resolveElectronicInvoice` of the service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE` answer the documents of an invoice: of an issued one those archived at its issue, the same bytes every time whatever the company, the options or the arguments say since, and of a draft those rendered with the arguments:

```ts
// src/services/invoice-document.function.ts
import { Readable } from 'node:stream';

import { inject } from 'zibri';
import { Invoice, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export async function resolveInvoicePdf(invoice: Invoice): Promise<Readable> {
    return await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE)
        .resolvePdf(invoice, 'de', 'Europe/Berlin', 'x-rechnung', undefined);
}
```

`generateInvoicePdf` of the pdf service renders an invoice whatever its state. An invoice issued before `archive` was set has no archived documents, and is rendered. `findDocument` finds the `InvoiceDocument` of an invoice. The archive keeps each document unchanged for its retention, checks it on every read and prunes it after, see [archiving documents](../data/archive.md).

An invoice is archived once: one that already has an `InvoiceDocument`, such as one a [restore of the tenant](../data/backup.md#rows-a-tenant-restore-keeps) brought back as a draft and that is issued again, keeps the documents it was sent with. `resolveKeptRowDivergences` of the document service answers the documents whose invoice is gone or a draft, which a restore of a tenant reports.

### Importing invoices issued elsewhere
An invoice sent before the application kept it, such as with another program, is kept as it was sent: `importIssuedInvoice(invoice, pdf, transaction)` of the document service archives the pdf it was sent as as its `InvoiceDocument`, without an electronic invoice, and writes the invoice as issued, with its `issuedAt` and its number as they were. Its issue finds its documents archived and renders none, so `resolvePdf` answers that pdf, and it is [booked](#booking-issued-invoices) like any other, on its `date`. It runs in the current tenant, and in the transaction given, so that an import of many invoices is all or nothing. Without `archive` it is refused with a `409`, and a pdf that does not start with `%PDF-` with a `400`:

```ts
// src/commands/import-invoices.function.ts
import { inject, Transaction } from 'zibri';
import { ImportedInvoiceData, Invoice, InvoiceDocumentServiceInterface, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export async function importInvoice(invoice: ImportedInvoiceData, pdf: Buffer, transaction: Transaction): Promise<Invoice> {
    const documentService: InvoiceDocumentServiceInterface = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_DOCUMENT_SERVICE);
    if (documentService.importIssuedInvoice == undefined) {
        throw new Error('The invoice document service imports no invoices.');
    }
    return await documentService.importIssuedInvoice(invoice, pdf, transaction);
}
```

The numbers drawn after an import continue after the numbers imported: `importIssuedInvoice` calls `recordImportedNumber` of the number service, which raises the counter a number of the format the company numbers in now was drawn from to at least its own. With the default format, `2026-ACME-07` raises the counter of its recipient in 2026, and the next invoice drawn for them is `2026-ACME-08`, and a credit note such as `2026-ACME-07-C2` the counter of the credit notes of its invoice. A number of another format, such as one of the program that issued it, changes nothing. A number continuing the counter of a recipient is refused with a `400` for an invoice without its `recipientId`. Import the abbreviations of the recipients as `InvoiceRecipientAbbreviation`s before, so their next numbers carry the ones of their old numbers.

## Booking issued invoices
With the [bookkeeping plugin](./bookkeeping-plugin.md#posting-invoices-and-credit-notes), an invoice and a credit note are posted into the books of their tenant once they are issued: when one is created with an `issuedAt` or a final number, or a draft gets either, through any write of a repository, see [keeping issued invoices unchanged](#keeping-issued-invoices-unchanged). The entry is posted before the invoice is written, in the transaction of the write, so an invoice whose transaction is rolled back posts nothing, and an invoice that cannot be posted is not issued. A write naming an `issuedAt` or a final number without a transaction runs in one of the data source of `Invoice`, started for it and committed once the invoice is written, so a write that fails, such as on a number taken meanwhile, posts nothing either. Other writes of an invoice run as they are called. The posting is a [write observer](../data/write-observers.md#writing-rows-along-with-a-write) of `Invoice` that requires a transaction.

A posting of your own implements `InvoicePostingInterface`, and is registered with a provider of the variant `INVOICE_POSTING_DI_VARIANT`, see [providing a value](../application/di.md#providing-a-value). It is handed the invoices a write issues, as they are once written, with the transaction of the write, and what it throws refuses the write. What it writes into the data source of `Invoice` is kept or rolled back with the invoice; a posting writing into another data source validates at startup that it writes into the one of `Invoice`, as the bookkeeping plugin does. A provider of the variant that holds `undefined` adds no posting, for a posting the application turns off at startup.

## Reading what of an invoice is paid
`resolvePaymentState` of the service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PAYMENT_SERVICE` answers what of an invoice is paid and what is open, after tax:

```ts
// src/services/invoice-payment.function.ts
import { inject } from 'zibri';
import { Invoice, InvoicePaymentState, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

export async function resolveInvoicePaymentState(invoice: Invoice): Promise<InvoicePaymentState | undefined> {
    return await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PAYMENT_SERVICE).resolvePaymentState(invoice);
}
```

| Property | What it is |
|---|---|
| `total` | The total of the invoice after tax |
| `credited` | What the [credit notes](#cancelling-an-invoice) referencing it credit, after tax |
| `paid` | What the payment sources know as paid |
| `open` | The total less what is credited and what is paid. Below zero when more was paid than the credit notes leave, which is owed back |
| `status` | `OPEN` with nothing paid, `PARTLY_PAID` with a part paid and a part open, `PAID` with nothing open, and `CREDITED` when the credit notes credit all of it and nothing was paid |

What is paid comes from the payment sources, such as the matches of the [bank plugin](./bank-plugin.md#matching-transactions-with-invoices) with `matching` set. Without a source, nothing is known of payments, and `resolvePaymentState` answers undefined. `resolvePaymentStates` reads the states of many invoices at once, in their order.

A source of your own implements `InvoicePaymentSourceInterface`, and is registered with a provider of the variant `INVOICE_PAYMENT_SOURCE_DI_VARIANT`, see [providing a value](../application/di.md#providing-a-value). What every source answers is added up, and a source answering undefined tracks no payments.

## Reading invoices through the routes
`InvoicingController` has the routes a frontend lists the invoices and credit notes of a tenant with, and reads one and its documents by. Extend it with a `@Controller` of your own, at the path you choose, and add it to the `controllers` of your application:

```ts
// src/controllers/invoicing.controller.ts
import { Controller } from 'zibri';
import { InvoicingController } from 'zibri/plugin/invoicing';

@Controller('/invoicing', { versions: 'all' })
export class AppInvoicingController extends InvoicingController {}
```

Spread `ZIBRI_INVOICING_PERMISSIONS` into your tenant permissions, and `ZIBRI_INVOICING_PLATFORM_PERMISSIONS` into your platform permissions where an operator reads the invoices of every tenant, see [declaring permissions](../auth/roles-and-permissions.md#declaring-permissions):

```ts
// src/models/permissions.ts
import {
    DefinedPermissions,
    definePermissions,
    DefinedPlatformPermissions,
    definePlatformPermissions,
    ZIBRI_PERMISSIONS,
    ZIBRI_PLATFORM_PERMISSIONS
} from 'zibri';
import { ZIBRI_INVOICING_PERMISSIONS, ZIBRI_INVOICING_PLATFORM_PERMISSIONS } from 'zibri/plugin/invoicing';

const PERMISSIONS = [...ZIBRI_PERMISSIONS, ...ZIBRI_INVOICING_PERMISSIONS] as const;
const PLATFORM_PERMISSIONS = [...ZIBRI_PLATFORM_PERMISSIONS, ...ZIBRI_INVOICING_PLATFORM_PERMISSIONS] as const;

export const Permissions: DefinedPermissions<typeof PERMISSIONS> = definePermissions(PERMISSIONS);
export const PlatformPermissions: DefinedPlatformPermissions<typeof PLATFORM_PERMISSIONS> = definePlatformPermissions(PLATFORM_PERMISSIONS);
```

| Permission | Lets |
|---|---|
| `invoicing.invoices.read` | A member list the invoices of the tenant, and read each and its documents |
| `invoicing.invoices.write` | A member [write the invoices](#writing-invoices-through-the-routes) of the tenant: create, change and delete drafts, issue them, cancel issued invoices and mail them again |
| `invoicing.mirror.manage` | A member read and choose where the pdfs of the issued invoices of the tenant are [mirrored to](#mirroring-issued-invoices) |
| `invoicing.invoices.read_all` | An operator do the same for every tenant, in a request naming no tenant, see [accepting a permission of either level](../auth/roles-and-permissions.md#accepting-a-permission-of-either-level). The list takes the `tenantId` of the invoices, and refuses a request naming neither with a `400` |

| Route | What it does | Permission |
|---|---|---|
| `GET /invoices` | A page of the invoices and credit notes with their `totals`, the latest day first, and the count of all matching. Takes `page`, `limit` up to 100, `search`, `recipientId`, `issued`, `type`, `open` and `tenantId`, `InvoiceQueryModel` of `zibri-contract` | `invoicing.invoices.read` |
| `GET /invoices/:id` | An invoice with its `totals` | `invoicing.invoices.read` |
| `GET /invoices/:id/pdf` | The pdf of an invoice, `<number>.pdf` | `invoicing.invoices.read` |
| `GET /invoices/:id/electronic-invoice` | The xml of the electronic invoice of an invoice, `<number>.xml`: the one archived, or a preview in the `conformance` it takes, such as `x-rechnung`. A `404` for an invoice archived without one | `invoicing.invoices.read` |

| Parameter of `GET /invoices` | Narrows to |
|---|---|
| `search` | The invoices whose number, or the company name, first name or last name of whose customer, contains it, whatever its case. A `%` or `_` of it is the character it is |
| `recipientId` | The invoices and credit notes of the recipient of this id |
| `issued` | The invoices with an `issuedAt`, `true`, or the drafts, `false` |
| `type` | `INVOICE` or `CREDIT_NOTE` |
| `open` | The invoices with something left to pay after their credit notes and payments, `true`, or with nothing, `false`, by [what of them is paid](#reading-what-of-an-invoice-is-paid). It leaves out the credit notes, which pay nothing, and is refused with a `400` without a payment source, such as the bank plugin with `matching` |

The pdf and the electronic invoice of an issued invoice are those [archived at its issue](#archiving-issued-invoices). Those of a draft, and of an invoice issued before `archive` was set, are rendered as the request asks for them, in the locale and as the electronic invoice of `archive` of the options, or in the locale of the request and as a pdf alone without it, in the time zone of the company of the invoice. The electronic invoice of such an invoice is a preview in the `conformance` the request names, or the one of `archive` of the options without it. A conformance that is not registered, or that writes no xml of its own, and none at all, are refused with a `400` naming those that do, such as `The conformance needs to be one of x-rechnung, peppol, zugferd.` An archived invoice is answered as it was archived, whatever the `conformance`. `findInvoices` of the service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_SERVICE` finds a page of the invoices from your own code. An `open` reads every invoice the other parameters match, so narrow it by `issued` or a `search`.

## Writing invoices through the routes
`InvoiceDraftsController` has the routes a frontend writes the invoices of a tenant with. Extend it at the path of the invoices of your `InvoicingController`, such as `/invoicing/invoices` beside one at `/invoicing`, and add it to the `controllers` of your application:

```ts
// src/controllers/invoice-drafts.controller.ts
import { Controller } from 'zibri';
import { InvoiceDraftsController } from 'zibri/plugin/invoicing';

@Controller('/invoicing/invoices', { versions: 'all' })
export class AppInvoiceDraftsController extends InvoiceDraftsController {}
```

| Route | What it does | Permission |
|---|---|---|
| `POST /invoices` | Creates a draft for a `recipientId`, with a temporary number, `NewInvoiceDraftModel` of `zibri-contract`. It states the address the recipient service answers, unless it names a `customerAddressData` | `invoicing.invoices.write` |
| `PATCH /invoices/:id` | Changes a draft, `InvoiceDraftChangeModel` of `zibri-contract`. An issued invoice is refused with a `409`, as it is [cancelled](#cancelling-an-invoice) rather than changed | `invoicing.invoices.write` |
| `DELETE /invoices/:id` | Deletes a draft. An issued invoice is refused with a `409` | `invoicing.invoices.write` |
| `POST /invoices/:id/issue` | Issues a draft with its final number, [archives](#archiving-issued-invoices) and [books](#booking-issued-invoices) it, and mails it to its recipient. An issued invoice is refused with a `409` | `invoicing.invoices.write` |
| `POST /invoices/:id/cancel` | Cancels an issued invoice with a credit note of all of it, and mails the credit note to its recipient | `invoicing.invoices.write` |
| `POST /invoices/:id/resend-mail` | Mails an issued invoice or credit note to its recipient again. A draft is refused with a `409` | `invoicing.invoices.write` |

A mail is queued in the transaction issuing the invoice, so it is sent once the invoice is issued, and never when issuing fails. It is written in the default locale, with the pdf [archived](#archiving-issued-invoices) at the issue attached, or else one rendered as `GET /invoices/:id/pdf` renders it. Its subject is `Invoice <number>`, or `Credit note <number> for invoice <number>`. An invoice naming no `recipientId`, such as one [imported](#importing-invoices-issued-elsewhere), is not issued, cancelled or mailed, and is refused with a `409`.

The plugin knows the recipients of the invoices by their `recipientId` alone. A service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE` answers the address a new draft states and where its mails go, such as from the customers of your application:

```ts
// src/services/customer-recipient.service.ts
import { $ts, defineProvider, NotFoundError, Transaction } from 'zibri';
import { InvoiceAddress, InvoiceRecipientServiceInterface, ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from 'zibri/plugin/invoicing';

type Customer = {
    address: InvoiceAddress,
    email: string
};

declare function findCustomer(id: string, transaction?: Transaction): Promise<Customer | undefined>;

class CustomerRecipientService implements InvoiceRecipientServiceInterface {
    async resolveInvoiceAddress(recipientId: string, transaction?: Transaction): Promise<InvoiceAddress> {
        return (await this.resolveCustomer(recipientId, transaction)).address;
    }

    async resolveEmailRecipients(recipientId: string, transaction?: Transaction): Promise<string[]> {
        return [(await this.resolveCustomer(recipientId, transaction)).email];
    }

    private async resolveCustomer(id: string, transaction?: Transaction): Promise<Customer> {
        const customer: Customer | undefined = await findCustomer(id, transaction);
        if (customer == undefined) {
            throw new NotFoundError($ts`Could not find the customer "${id}".`);
        }
        return customer;
    }
}

defineProvider({ token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_RECIPIENT_SERVICE, useClass: CustomerRecipientService });
```

The mail is a tsx template under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_EMAIL_TEMPLATE`, an `InvoiceEmailTemplate`, see [queueing an email](../templates/email.md#queueing-an-email). A credit note names the invoice it corrects in `precedingInvoices`:

```tsx
// src/templates/emails/invoice.tsx
import { $ts, Mjml, MjBody, MjColumn, MjSection, MjText } from 'zibri';
import { InvoiceEmailTemplate, InvoiceType } from 'zibri/plugin/invoicing';

export const InvoiceEmail: InvoiceEmailTemplate = ({ invoice, company }) => {
    return (
        <Mjml>
            <MjBody>
                <MjSection>
                    <MjColumn>
                        <MjText>
                            {invoice.type === InvoiceType.CREDIT_NOTE
                                ? $ts`Attached is the credit note ${invoice.number} for the invoice ${invoice.precedingInvoices?.[0]?.number ?? ''}.`
                                : $ts`Attached is the invoice ${invoice.number}.`}
                        </MjText>
                        <MjText>{company.name}</MjText>
                    </MjColumn>
                </MjSection>
            </MjBody>
        </Mjml>
    );
};
```

Both are undefined by default, as only an application writing invoices needs them: a route that needs one refuses the request with a `500` naming the token. `email` of the options, an `InvoiceEmailOptions`, sends a copy of each mail to its `bcc`, such as the bookkeeping of the company, and an answer to its `replyTo`. `issue` of the service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_WRITING_SERVICE` issues a draft from your own code, in a transaction of yours if you pass one.

## Recurring invoices
A `RecurringInvoice` bills an invoice of its items to a recipient for each period of its [`recurrence`](../data/recurrences.md#adding-a-recurrence-to-a-model), such as each month: a period runs from a day of the recurrence to the day before the next one. The invoice states the period as its [`performancePeriod`](#invoicing-a-period), and its last day as its `performanceDate`. A recurring invoice `billedIn` `advance` bills a period on its first day, the day of the invoice, and one `billedIn` `arrears` on the day after its last. The `until` and `count` of the recurrence end the periods billed. Each invoice is due `daysToPay` after its day, and states the address the [recipient service](#writing-invoices-through-the-routes) resolves as it is created.

`RecurringInvoiceCronJob` bills the periods due once a day, at 00:45 in the `defaultTimezone` of the [localize options](../templates/localization.md). Each period is billed once, also when the server was down on its day: a run bills every period due since the recurring invoice is active and not billed yet. A recurring invoice that `creates` a `draft` leaves it for a person to issue. One that `creates` `issued` invoices issues and mails the draft at once, as `POST /invoices/:id/issue` does, and keeps the draft when issuing fails, such as for an invoice the books cannot post, and logs a warning. A period whose draft cannot be created, such as of a recipient since deleted, is logged and billed by the next run.

A recurring invoice is active from the day it is created: a `startsOn` in the past bills no period before that day. A change of its `recurrence`, `startsOn` or `timezone`, and resuming it with `paused: false`, start it from that day again, so a period of a pause is not billed after the fact. Deleting it keeps the invoices it created.

Declare `RecurringInvoice` and `RecurringInvoiceOccurrence` in the data source of `Invoice`, provide an [`INVOICE_RECIPIENT_SERVICE`](#writing-invoices-through-the-routes), which the plugin checks at startup, and an `INVOICE_EMAIL_TEMPLATE` for one that issues. Without the entities, the cron job does nothing. Extend `RecurringInvoicesController` at a path of its own, such as `/invoicing/recurring-invoices`:

```ts
// src/controllers/recurring-invoices.controller.ts
import { Controller } from 'zibri';
import { RecurringInvoicesController } from 'zibri/plugin/invoicing';

@Controller('/invoicing/recurring-invoices', { versions: 'all' })
export class AppRecurringInvoicesController extends RecurringInvoicesController {}
```

| Route | What it does | Permission |
|---|---|---|
| `GET /recurring-invoices` | The recurring invoices, of the recipient of a `recipientId` if it takes one, the one most recently active first, by `activeFrom` | `invoicing.invoices.read` |
| `GET /recurring-invoices/:id` | A recurring invoice | `invoicing.invoices.read` |
| `POST /recurring-invoices` | Creates a recurring invoice, `NewRecurringInvoiceModel` of `zibri-contract`. A recurrence that does not fit is refused with a `400`, and a recipient the recipient service does not know with a `404` | `invoicing.invoices.write` |
| `PATCH /recurring-invoices/:id` | Changes a recurring invoice, `RecurringInvoiceChangeModel` of `zibri-contract`, and pauses or resumes it by `paused`. Its recipient stays | `invoicing.invoices.write` |
| `DELETE /recurring-invoices/:id` | Deletes a recurring invoice. Its invoices stay | `invoicing.invoices.write` |

`createDueInvoices` of the service under `ZIBRI_INVOICING_PLUGIN_DI_TOKENS.RECURRING_INVOICE_SERVICE` bills the periods due at a moment, in the active tenant, as the cron job does.

## Mirroring issued invoices
The pdf of each invoice and credit note a tenant issues is written into a folder of its WebDAV server, such as its Nextcloud, through the [file mirror](../endpoints/file-mirror.md), once the tenant chose where. Its `InvoiceMirror` names a [connection](../endpoints/web-dav.md#letting-tenants-manage-their-connections) of the tenant, a `folder` below the url of the connection, such as `files/ada` of a Nextcloud, and the `paths` below the folder each pdf is written to, such as one folder by year and one per customer. A path is a template of `{year}`, the year the invoice was issued in, in the time zone of its company, `{number}`, its number, which every path names, so that no two invoices share a file, and `{recipient}`, the folder of its recipient: the name `resolveFolderName` of the [recipient service](#writing-invoices-through-the-routes) answers, else the company or the person of the address of the invoice. A `/` in a value is written as `-`, so that each value stays in its segment.

The pdf is the one [archived](#archiving-issued-invoices) at its issue, the one its recipient was mailed, or one rendered as the routes render it without an archive. It is queued in the transaction of the issue, by a [posting](#booking-issued-invoices) the plugin registers, so an invoice whose issue is rolled back mirrors nothing, and the file mirror writes it once the transaction is committed: an invoice written by a draft issued through the routes, a recurring invoice, a credit note and an invoice imported with `importIssuedInvoice` alike. A file somebody changed in the folder is left as it is, see [handling a file somebody changed](../endpoints/file-mirror.md#handling-a-file-somebody-changed), and one that holds the same pdf already is taken as written. An invoice issued before the tenant chose where is not mirrored.

Declare `InvoiceMirror` in the data source of `Invoice`, with `MirroredFile`, `FileMirrorRequest` and `TenantWebDavConnection` of the file mirror, which the plugin checks at startup. Extend `InvoiceMirrorController` at a path of its own, such as `/invoicing/mirror`:

```ts
// src/controllers/invoice-mirror.controller.ts
import { Controller } from 'zibri';
import { InvoiceMirrorController } from 'zibri/plugin/invoicing';

@Controller('/invoicing/mirror', { versions: 'all' })
export class AppInvoiceMirrorController extends InvoiceMirrorController {}
```

| Route | What it does | Permission |
|---|---|---|
| `GET /mirror` | Where the tenant mirrors its invoices to. A `404` while it mirrors none | `invoicing.mirror.manage` |
| `PUT /mirror` | Sets where the invoices issued from then on are mirrored to, `InvoiceMirrorInputModel` of `zibri-contract`. A folder the server has no folder at, and paths that are no templates of one file per invoice, 1 to 10 of them, are refused with a `400`, a connection the tenant does not have with a `404`, and a server that cannot be reached with a `503` | `invoicing.mirror.manage` |
| `DELETE /mirror` | Stops mirroring the invoices of the tenant. What was mirrored stays in the folder | `invoicing.mirror.manage` |

A connection is not deleted while the invoice mirror of its tenant writes through it, see [keeping a connection that is in use](../endpoints/web-dav.md#keeping-a-connection-that-is-in-use). The conflicts of the files are listed and resolved through the routes of the [file mirror](../endpoints/file-mirror.md#letting-tenants-resolve-conflicts-and-share-folders).

## Working with an AI assistant
The plugin has [MCP tools](./mcp-plugin.md) for an AI assistant calling as a service account, which only read:

| Tool | What it does | Permission |
|---|---|---|
| `invoicing.invoices.find` | Finds the invoices and credit notes by the parameters of `GET /invoices`: `search`, `issued`, `type` and `open`. 50 a page | `invoicing.invoices.read` |
| `invoicing.invoices.get` | Reads an invoice or credit note, such as the one a suggested match of a bank transaction names | `invoicing.invoices.read` |

What a tool answers is sent to the provider of the model, so an invoice is answered as an `AssistantInvoice`: its number, type, days, currency, totals before and after tax, whether it is issued or self-billed, [what of it is paid](#reading-what-of-an-invoice-is-paid), and the name of its customer, without the address, the contact details or the items. What is paid is null without a payment source.

Provide the tools with `provideInvoicingMcpTools`, beside `ZibriMcpPlugin`:

```ts
// src/providers.ts
import { DiProvider } from 'zibri';
import { provideInvoicingMcpTools } from 'zibri/plugin/invoicing';

export const providers: DiProvider<unknown>[] = [...provideInvoicingMcpTools()];
```

## Configuring the plugin
The tokens of `ZIBRI_INVOICING_PLUGIN_DI_TOKENS`. The plugin checks at startup that the required ones are provided.

| Token | Type | What it is |
|---|---|---|
| [`COMPANY_INFO_SERVICE`](#setting-it-up) | `CompanyInfoServiceInterface` | The company each tenant issues its invoices as. Required |
| [`OPTIONS_INPUT`](#setting-it-up) | `InvoicingOptionsInput` | The labels, [font](#choosing-the-font), font sizes, [page size](#choosing-the-page-size), [numbering format](#numbering-invoices), [whether issued invoices are read only](#keeping-issued-invoices-unchanged) and [how they are archived](#archiving-issued-invoices). The labels of the plugin in the locale of the pdf, Roboto, A4, four digit numbers and no archive by default |
| `OPTIONS` | `InvoicingOptions` | `OPTIONS_INPUT` merged over the defaults. Read, not provided |
| `INVOICE_NUMBER_SERVICE` | `InvoiceNumberServiceInterface` | Numbers the invoices and credit notes. `InvoiceNumberService` by default |
| [`INVOICE_CANCELLATION_SERVICE`](#cancelling-an-invoice) | `InvoiceCancellationServiceInterface` | Creates the credit notes. `InvoiceCancellationService` by default |
| `INVOICE_CALC_SERVICE` | `InvoiceCalcServiceInterface` | Calculates the amounts of an invoice. `InvoiceCalcService` by default |
| [`INVOICE_PAYMENT_SERVICE`](#reading-what-of-an-invoice-is-paid) | `InvoicePaymentServiceInterface` | Resolves what of an invoice is paid and open. `InvoicePaymentService` by default |
| `INVOICE_PDF_SERVICE` | `InvoicePdfServiceInterface` | Renders the pdf of an invoice. `InvoicePdfService` by default |
| `INVOICE_CONFORMANCE_SERVICES` | `InvoiceConformanceServiceInterface[]` | Write the electronic invoices. XRechnung, Peppol and ZUGFeRD by default |
| [`INVOICE_DOCUMENT_SERVICE`](#archiving-issued-invoices) | `InvoiceDocumentServiceInterface` | Archives and answers the documents of the invoices. `InvoiceDocumentService` by default |
| [`INVOICE_SERVICE`](#reading-invoices-through-the-routes) | `InvoiceServiceInterface` | Finds a page of the invoices. `InvoiceService` by default |
| [`INVOICE_WRITING_SERVICE`](#writing-invoices-through-the-routes) | `InvoiceWritingServiceInterface` | Writes, issues, cancels and mails the invoices. `InvoiceWritingService` by default |
| [`INVOICE_RECIPIENT_SERVICE`](#writing-invoices-through-the-routes) | `InvoiceRecipientServiceInterface` | The address and the mail addresses of the recipients of the invoices. Undefined by default, required to write invoices |
| [`RECURRING_INVOICE_SERVICE`](#recurring-invoices) | `RecurringInvoiceServiceInterface` | Writes the recurring invoices and bills their periods. `RecurringInvoiceService` by default |
| [`INVOICE_MIRROR_SERVICE`](#mirroring-issued-invoices) | `InvoiceMirrorServiceInterface` | Keeps the invoice mirror, and mirrors the pdf of each invoice issued. `InvoiceMirrorService` by default |
| `INVOICE_MIRROR_ISSUED_INVOICES` | `InvoicePostingInterface \| undefined` | The `INVOICE_MIRROR_SERVICE`, handed every invoice a write issues through the variant `INVOICE_POSTING_DI_VARIANT`. Undefined while your data source declares no `InvoiceMirror` |
| `INVOICE_MIRROR_USAGE_FINDER` | `TenantWebDavConnectionUsageFinderInterface` | Keeps the connection of an invoice mirror. `InvoiceMirrorUsageFinder` by default |
| [`INVOICE_EMAIL_TEMPLATE`](#writing-invoices-through-the-routes) | `InvoiceEmailTemplate` | The template of the mail sending an issued invoice or credit note. Undefined by default, required to issue, cancel and send invoices |
| `KEPT_ROW_CHECK` | `KeptRowCheckInterface` | Answers the documents whose invoice is gone or a draft after a restore of a tenant. The `INVOICE_DOCUMENT_SERVICE` by default |
| `DOCUMENT_FILE_STORE` | `string` | The `store` of `archive` of the options, which `InvoiceDocument` reads. Read, not provided |

## Requirements
Your data source declares these entities:

| Entity | Needed when |
|---|---|
| `Invoice`, `NumberInvoices`, `InvoiceRecipientAbbreviation` | The plugin is registered |
| `InvoiceDocument`, `FileRecord`, `ChainGap`, `ChainAnchor` | `archive` of the options is set, in the data source of `Invoice` |
| `RecurringInvoice`, `RecurringInvoiceOccurrence` | Your application bills [recurring invoices](#recurring-invoices), in the data source of `Invoice` |
| `InvoiceMirror`, `MirroredFile`, `FileMirrorRequest`, `TenantWebDavConnection` | Your application [mirrors issued invoices](#mirroring-issued-invoices), `InvoiceMirror` and `FileMirrorRequest` in the data source of `Invoice` |

How large each table grows, and what deletes its rows, is in [framework tables](../data/framework-tables.md).

## See also
- [Plugins](../application/plugin.md) — registering a plugin, and writing your own
- [Document generation](../templates/document.md) — building PDF documents of your own
- [Importing bank statements](./bank-plugin.md) — matching the payments received with the invoices they pay
- [Keeping the books](./bookkeeping-plugin.md) — posting the invoices and credit notes issued
- [Tenancy](../data/tenancy.md) — the tenant an invoice belongs to
- [Observing writes](../data/write-observers.md) — how issued and referenced invoices are kept unchanged, and posted
- [Serving AI assistants over MCP](./mcp-plugin.md) — the endpoint the tools of an AI assistant are called at

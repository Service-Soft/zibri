import { Inject } from '../../../../../di/decorators/inject.decorator';
import { ZIBRI_DI_TOKENS } from '../../../../../di/default/zibri-di-tokens.default';
import { PdfDocumentDefinition, PdfAttachmentDefinition, PdfDocument } from '../../../../../document/pdf.utilities';
import { XmlString } from '../../../../../document/xml-string.type';
import { XmlUtilities } from '../../../../../document/xml.utilities';
import { InternalError } from '../../../../../error-handling/internal-error.model';
import { MimeType } from '../../../../../http/mime-type.enum';
import { getZonedDate } from '../../../../../localization/get-zoned-date.function';
import { type LocalizeServiceInterface } from '../../../../../localization/localize-service.interface';
import { type Timezone } from '../../../../../localization/models/timezone.model';
import { ZonedDate } from '../../../../../localization/models/zoned-date.model';
import { BigNumber, NumberUtilities } from '../../../../../utilities/number.utilities';
import { optionalPeer } from '../../../../../utilities/optional-peer.function';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../../../invoicing.tokens';
import { CompanyInfo } from '../../../models/company-info.model';
import { ElectronicAddress } from '../../../models/electronic-address.model';
import { InvoiceAddress } from '../../../models/invoice-address.model';
import { InvoiceReference } from '../../../models/invoice-reference.model';
import { InvoiceType } from '../../../models/invoice-type.enum';
import { Invoice } from '../../../models/invoice.model';
import { type InvoicingOptions } from '../../../models/invoicing-options.model';
import { Vat } from '../../../models/vat.model';
import { type CompanyInfoServiceInterface } from '../../company-info-service.interface';
import { type InvoiceCalcServiceInterface } from '../../invoice-calc-service.interface';
import { validateInvoiceTotal } from '../../validate-invoice-total.function';
import { InvoiceConformance, InvoiceConformanceServiceInterface } from '../invoice-conformance-service.interface';
import { CiiCrossIndustryInvoice } from './cii/cii-cross-industry-invoice.model';
import { CiiDateTime } from './cii/cii-date-time.model';
import { CiiHeaderTradeSettlement } from './cii/cii-header-trade-settlement.model';
import { CiiPaymentMeans } from './cii/cii-payment-means.model';
import { CiiReferencedDocument } from './cii/cii-referenced-document.model';
import { CiiSchemedId } from './cii/cii-schemed-id.model';
import { CiiTaxRegistration } from './cii/cii-tax-registration.model';
import { CiiTradeContact } from './cii/cii-trade-contact.model';
import { CiiTradeLineItem } from './cii/cii-trade-line-item.model';
import { CiiTradeParty } from './cii/cii-trade-party.model';
import { CiiTradeTax } from './cii/cii-trade-tax.model';
import { FacturXConformanceLevel } from './factur-x-conformance-level.type';

/**
 * The different possible document context ids.
 */
export type EN16931DocumentContextId = 'urn:cen.eu:en16931:2017'
    | 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0'
    | 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';

/**
 * The namespace of the XMP metadata naming the xml a ZUGFeRD / Factur-X pdf carries.
 */
const FACTUR_X_NAMESPACE: string = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';

/**
 * The categories whose VAT breakdown states why the VAT does not apply (BR-E-10, BR-AE-10, BR-IC-10, BR-G-10,
 * BR-O-10). Every other category states no reason.
 */
const CATEGORIES_WITH_EXEMPTION_REASON: ReadonlySet<string> = new Set(['E', 'AE', 'K', 'G', 'O']);

/**
 * The category of services outside the scope of VAT, which states no rate and no VAT identifier, and shares an
 * invoice with no other category (BR-O-*).
 */
const OUTSIDE_SCOPE_OF_VAT: string = 'O';

/**
 * Base service shared by all the specific standards that conform to EN16931.
 */
export abstract class EN16931ConformanceService implements InvoiceConformanceServiceInterface<Invoice> {

    abstract readonly name: InvoiceConformance;

    abstract readonly documentContextId: EN16931DocumentContextId;

    /**
     * The ZUGFeRD / Factur-X profile the pdf is written in, as a PDF/A-3 carrying the xml as the alternative of its
     * content. Undefined for a pdf with the xml attached alone, as for a standard ZUGFeRD has no profile for.
     */
    readonly facturXConformanceLevel: FacturXConformanceLevel | undefined = undefined;

    constructor(
        @Inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS)
        protected readonly options: InvoicingOptions,
        @Inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CALC_SERVICE)
        protected readonly invoiceCalcService: InvoiceCalcServiceInterface<Invoice>,
        @Inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE)
        private readonly companyInfoService: CompanyInfoServiceInterface,
        @Inject(ZIBRI_DI_TOKENS.LOCALIZE_SERVICE)
        private readonly localizeService: LocalizeServiceInterface
    ) {
        // at startup rather than at the first invoice, like pdfmake in the invoice pdf service. The
        // document is checked with saxes, like every document generateFrom writes
        optionalPeer('saxes', 'Invoices conforming to EN16931');
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async updateDocumentDefinition(invoice: Invoice, definition: PdfDocumentDefinition, timezone: Timezone): Promise<void> {
        const now: Date = new Date();
        const xml: XmlString = await this.generateXml(invoice, timezone);
        if (this.facturXConformanceLevel == undefined) {
            definition.attachments.push({
                src: Buffer.from(xml),
                options: { name: 'invoice.xml', creationDate: now, modifiedDate: now, type: MimeType.XML }
            });
            return;
        }
        // ZUGFeRD / Factur-X carry the xml in a PDF/A-3, whichever pdf the definition asked for
        definition.version = '1.7';
        definition.subset = 'PDF/A-3b';
        const attachment: PdfAttachmentDefinition = {
            src: Buffer.from(xml),
            options: {
                name: this.getFacturXFileName(this.facturXConformanceLevel),
                description: 'The electronic invoice of this pdf',
                creationDate: now,
                modifiedDate: now,
                type: MimeType.TEXT_XML,
                relationship: 'Alternative'
            }
        };
        definition.attachments.push(attachment);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    updateDocument(doc: PdfDocument): void {
        if (this.facturXConformanceLevel == undefined) {
            return;
        }
        // what tells a reader the pdf is a ZUGFeRD / Factur-X invoice, and which of its attachments is the xml: the
        // values, and the schema PDF/A requires for metadata of a namespace of its own
        doc.appendXML(this.getFacturXMetadata(this.facturXConformanceLevel));
    }

    /**
     * Gets the name a ZUGFeRD / Factur-X pdf carries its xml under.
     * @param level - The profile.
     * @returns The name of the file.
     */
    private getFacturXFileName(level: FacturXConformanceLevel): string {
        switch (level) {
            case 'EN 16931': {
                return 'factur-x.xml';
            }
            case 'XRECHNUNG': {
                return 'xrechnung.xml';
            }
        }
    }

    /**
     * Gets the XMP metadata of a ZUGFeRD / Factur-X pdf.
     * @param level - The profile.
     * @returns The metadata, as rdf descriptions.
     */
    private getFacturXMetadata(level: FacturXConformanceLevel): string {
        const properties: [string, string][] = [
            ['DocumentFileName', 'The name of the embedded XML document'],
            ['DocumentType', 'The type of the hybrid document in capital letters, e.g. INVOICE or ORDER'],
            ['Version', 'The actual version of the standard applying to the embedded XML document'],
            ['ConformanceLevel', 'The conformance level of the embedded XML document']
        ];
        return [
            `<rdf:Description xmlns:fx="${FACTUR_X_NAMESPACE}" rdf:about="">`,
            '<fx:DocumentType>INVOICE</fx:DocumentType>',
            `<fx:DocumentFileName>${this.getFacturXFileName(level)}</fx:DocumentFileName>`,
            '<fx:Version>1.0</fx:Version>',
            `<fx:ConformanceLevel>${level}</fx:ConformanceLevel>`,
            '</rdf:Description>',
            '<rdf:Description xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"'
            + ' xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"'
            + ' xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#" rdf:about="">',
            '<pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">',
            '<pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>',
            `<pdfaSchema:namespaceURI>${FACTUR_X_NAMESPACE}</pdfaSchema:namespaceURI>`,
            '<pdfaSchema:prefix>fx</pdfaSchema:prefix>',
            '<pdfaSchema:property><rdf:Seq>',
            ...properties.map(([name, description]) => [
                '<rdf:li rdf:parseType="Resource">',
                `<pdfaProperty:name>${name}</pdfaProperty:name>`,
                '<pdfaProperty:valueType>Text</pdfaProperty:valueType>',
                '<pdfaProperty:category>external</pdfaProperty:category>',
                `<pdfaProperty:description>${description}</pdfaProperty:description>`,
                '</rdf:li>'
            ].join('')),
            '</rdf:Seq></pdfaSchema:property>',
            '</rdf:li></rdf:Bag></pdfaExtension:schemas>',
            '</rdf:Description>'
        ].join('\n');
    }

    /**
     * Writes the invoice as the Cross Industry Invoice document EN16931 exchanges it as.
     * @param invoice - The invoice.
     * @param timezone - The invoice's time zone, deciding which calendar day each of its dates falls on.
     * @returns The document, indented.
     */
    async generateXml(invoice: Invoice, timezone: Timezone): Promise<XmlString> {
        await this.validateInvoice(invoice);
        // the company of the invoice's own tenant, whichever tenant asks for it
        const company: CompanyInfo = await this.companyInfoService.resolveCompanyInfo(invoice.tenantId);
        const document: CiiCrossIndustryInvoice = await this.resolveCrossIndustryInvoice(
            invoice,
            timezone,
            company,
            company.ceo,
            this.documentContextId
        );
        return await XmlUtilities.generateFrom(CiiCrossIndustryInvoice, document, { indent: true });
    }

    /**
     * Validates that the invoice can be stated in the standard.
     * @param invoice - The invoice.
     * @throws When it cannot.
     */
    protected async validateInvoice(invoice: Invoice): Promise<void> {
        // BR-DEC-* allow two decimals for every amount, and rounding to fewer than the currency has
        // would state other amounts than the invoice's pdf
        const minorUnits: number = this.localizeService.getCurrencyMinorUnits(invoice.currency);
        if (minorUnits > 2) {
            throw new InternalError(`EN 16931 allows amounts of at most two decimals, and ${invoice.currency} has ${minorUnits}.`);
        }
        // EN 16931 has any number of them, its CII syntax one
        if ((invoice.precedingInvoices?.length ?? 0) > 1) {
            throw new InternalError(
                `A Cross Industry Invoice states one preceding invoice, and ${invoice.number} `
                + `references ${invoice.precedingInvoices?.length}.`
            );
        }
        for (const [i, item] of invoice.items.entries()) {
            if (CATEGORIES_WITH_EXEMPTION_REASON.has(item.vat.categoryCode) && !item.vat.exemptionReason) {
                throw new InternalError(
                    `Item ${i + 1} of ${invoice.number} needs an exemptionReason, as EN 16931 states why the VAT `
                    + `of the category ${item.vat.categoryCode} does not apply.`
                );
            }
            // a rate would charge a tax, which EN 16931 states as 0 outside the scope of VAT
            if (item.vat.categoryCode === OUTSIDE_SCOPE_OF_VAT && item.vat.rate !== 0) {
                throw new InternalError(
                    `Item ${i + 1} of ${invoice.number} needs a rate of 0, as EN 16931 states no tax for the category `
                    + `${OUTSIDE_SCOPE_OF_VAT} (BR-O-09), and it has ${item.vat.rate}.`
                );
            }
        }
        const categories: Set<string> = new Set(invoice.items.map(item => item.vat.categoryCode));
        if (categories.has(OUTSIDE_SCOPE_OF_VAT) && categories.size > 1) {
            throw new InternalError(
                `The items of ${invoice.number} need to be all or none outside the scope of VAT, as EN 16931 states `
                + `no other category beside the category ${OUTSIDE_SCOPE_OF_VAT} (BR-O-11).`
            );
        }
        if (invoice.selfBilled === true) {
            this.validateSelfBilledSeller(invoice);
        }
        await validateInvoiceTotal(invoice, this.invoiceCalcService, this.localizeService);
    }

    /**
     * Validates that the customer, the seller of a self-billed invoice, can be stated as one.
     * @param invoice - The self-billed invoice.
     * @throws When the customer lacks what EN 16931 requires of a seller.
     */
    private validateSelfBilledSeller(invoice: Invoice): void {
        const customer: InvoiceAddress = invoice.customerAddressData;
        // the seller is identified by its VAT identifier or its legal registration (BR-CO-26), and one
        // outside the scope of VAT states no VAT identifier (BR-O-02), so its tax number identifies it
        if (this.isOutsideScopeOfVat(invoice) ? !customer.taxNumber : !customer.vatNumber && !customer.taxNumber) {
            throw new InternalError(
                `The customer of the self-billed ${invoice.number} is its seller, which EN 16931 identifies by its VAT `
                + 'or tax number: provide one (invoice.customerAddressData.vatNumber or .taxNumber), and the tax number '
                + 'for items outside the scope of VAT.'
            );
        }
        if (!customer.iban) {
            throw new InternalError(
                `The self-billed ${invoice.number} is paid to its customer: provide their iban (invoice.customerAddressData.iban).`
            );
        }
    }

    /**
     * Resolves the electronic address a party is named by (BT-34 and BT-49).
     * @param party - Whose address it is: `'seller'` for the company and `'buyer'` for the customer, also of a
     * self-billed invoice, whose seller is the customer.
     * @param electronicAddress - The party's electronic address, if it has one.
     * @param email - The party's email, which names it without one.
     * @returns The address, as the document states it.
     * @throws When the party has neither.
     */
    // TODO 4.0: 'company' | 'customer', which says whose address it is on a self-billed invoice as well. 'seller' and
    // 'buyer' until then, with what they meant in 3.3, as an override of 3.3 branches on them
    protected resolveElectronicAddress(
        party: 'seller' | 'buyer',
        electronicAddress: ElectronicAddress | null | undefined,
        email: string | null | undefined
    ): CiiSchemedId {
        if (electronicAddress != undefined) {
            return { schemeId: electronicAddress.scheme, value: electronicAddress.value };
        }
        if (!email) {
            throw new InternalError(
                party === 'buyer'
                    ? 'No customer email has been provided (invoice.customerAddressData.email).'
                    : 'No company email has been provided (CompanyInfo.email).'
            );
        }
        return { schemeId: 'EM', value: email };
    }

    private async resolveCrossIndustryInvoice(
        invoice: Invoice,
        timezone: Timezone,
        company: CompanyInfo,
        tradeContact: string | undefined,
        documentContextId: EN16931DocumentContextId
        // urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0
    ): Promise<CiiCrossIndustryInvoice> {
        if (!tradeContact) {
            throw new InternalError('No trade contact has been provided. (This defaults to companyInfo.CEO)');
        }
        return {
            exchangedDocumentContext: {
                businessProcess: { id: 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0' },
                guideline: { id: documentContextId }
            },
            exchangedDocument: {
                id: invoice.number,
                typeCode: this.getTypeCode(invoice),
                issueDateTime: this.resolveDateTime(invoice.date, timezone)
            },
            supplyChainTradeTransaction: {
                lineItems: await this.resolveTradeLineItems(invoice),
                // a self-billed invoice is issued by its buyer, the company, for what the customer sells it
                agreement: invoice.selfBilled === true
                    ? {
                        buyerReference: '999',
                        seller: this.resolveCustomerParty(invoice, 'seller'),
                        buyer: this.resolveCompanyParty(invoice, company, tradeContact, 'buyer')
                    }
                    : {
                        buyerReference: '999',
                        seller: this.resolveCompanyParty(invoice, company, tradeContact, 'seller'),
                        buyer: this.resolveCustomerParty(invoice, 'buyer')
                    },
                // an invoice of a period states it as its invoicing period (BG-14) of the settlement, and no day of delivery
                delivery: invoice.performancePeriod == undefined
                    ? { event: { occurrence: this.resolveDateTime(invoice.performanceDate, timezone) } }
                    : {},
                settlement: await this.resolveTradeSettlement(invoice, company, timezone)
            }
        };
    }

    /**
     * Gets the type code of the invoice (BT-3).
     * @param invoice - The invoice.
     * @returns `380` for an invoice, `381` for a credit note, and `389` and `261` for those self-billed.
     */
    private getTypeCode(invoice: Invoice): string {
        // a credit note states positive amounts, which its type code says are credited
        if (invoice.type === InvoiceType.CREDIT_NOTE) {
            return invoice.selfBilled === true ? '261' : '381';
        }
        return invoice.selfBilled === true ? '389' : '380';
    }

    /**
     * Resolves how the invoice is paid: to the company, or for a self-billed one to the customer.
     * @param invoice - The invoice.
     * @param company - The company of the invoice's tenant.
     * @returns The payment means.
     * @throws When the account it is paid to is missing.
     */
    private resolvePaymentMeans(invoice: Invoice, company: CompanyInfo): CiiPaymentMeans {
        if (invoice.selfBilled === true) {
            // validated to be there by validateInvoice
            const iban: string = invoice.customerAddressData.iban ?? '';
            const bic: string | null | undefined = invoice.customerAddressData.bic;
            return { typeCode: '58', account: { iban }, institution: bic ? { bic } : undefined };
        }
        if (!company.iban || !company.bic) {
            throw new InternalError('At least the iban and bic need to be provided for payment information.');
        }
        return { typeCode: '58', account: { iban: company.iban }, institution: { bic: company.bic } };
    }

    private async resolveTradeSettlement(invoice: Invoice, company: CompanyInfo, timezone: Timezone): Promise<CiiHeaderTradeSettlement> {
        const paymentMeans: CiiPaymentMeans = this.resolvePaymentMeans(invoice, company);

        // taxes
        const taxes: CiiTradeTax[] = [];
        for (const taxGroup of await this.getTaxGroups(invoice)) {
            taxes.push({
                calculatedAmount: this.getAmount(await this.invoiceCalcService.getTotalTaxForTaxGroup(invoice, taxGroup, false), invoice),
                typeCode: 'VAT',
                // validated to be there by validateInvoice
                exemptionReason: CATEGORIES_WITH_EXEMPTION_REASON.has(taxGroup.categoryCode)
                    ? taxGroup.exemptionReason ?? undefined
                    : undefined,
                basisAmount: this.getAmount(await this.invoiceCalcService.getTotalBeforeTaxForTaxGroup(invoice, taxGroup, false), invoice),
                categoryCode: taxGroup.categoryCode,
                rateApplicablePercent: this.getBreakdownRateApplicablePercent(taxGroup)
            });
        }

        // summary
        const totalBeforeTax: string = this.getAmount(await this.invoiceCalcService.getTotalBeforeTax(invoice), invoice);
        const totalAfterTax: string = this.getAmount(await this.invoiceCalcService.getTotalAfterTax(invoice), invoice);
        const totalTax: string = this.getAmount(await this.invoiceCalcService.getTotalTax(invoice), invoice);
        return {
            currency: invoice.currency,
            paymentMeans,
            taxes,
            period: invoice.performancePeriod == undefined
                ? undefined
                : {
                    start: this.resolveDateTime(invoice.performancePeriod.start, timezone),
                    end: this.resolveDateTime(invoice.performancePeriod.end, timezone)
                },
            // payment terms
            paymentTerms: { dueDate: this.resolveDateTime(invoice.dueDate, timezone) },
            summation: {
                lineTotalAmount: totalBeforeTax,
                // ChargeTotalAmount
                // AllowanceTotalAmount
                taxBasisTotalAmount: totalBeforeTax,
                taxTotalAmount: { currency: invoice.currency, value: totalTax },
                grandTotalAmount: totalAfterTax,
                // TotalPrepaidAmount
                duePayableAmount: totalAfterTax
            },
            invoiceReference: this.resolveInvoiceReference(invoice, timezone)
        };
    }

    private resolveInvoiceReference(invoice: Invoice, timezone: Timezone): CiiReferencedDocument | undefined {
        const reference: InvoiceReference | undefined = invoice.precedingInvoices?.[0];
        if (reference == undefined) {
            return undefined;
        }
        return {
            issuerAssignedId: reference.number,
            formattedIssueDateTime: { dateTimeString: { format: '102', value: this.dateTo102(reference.date, timezone) } }
        };
    }

    /**
     * Resolves the customer as a party of the invoice: its buyer, or the seller of a self-billed one.
     * @param invoice - The invoice.
     * @param party - Which party the customer is.
     * @returns The party.
     */
    private resolveCustomerParty(invoice: Invoice, party: 'seller' | 'buyer'): CiiTradeParty {
        const customer: InvoiceAddress = invoice.customerAddressData;
        const seller: boolean = party === 'seller';
        // validated by validateInvoice for a seller
        const taxNumber: string | undefined = seller ? customer.taxNumber ?? undefined : undefined;
        return {
            name: this.getCustomerName(invoice),
            // the tax number registers the seller where no VAT identifier does (BR-CO-26)
            legalOrganization: taxNumber ? { id: taxNumber } : undefined,
            contact: seller ? this.resolveCustomerContact(customer) : undefined,
            address: {
                postcode: customer.postcode,
                lineOne: `${customer.street} ${customer.number}`,
                city: customer.city,
                countryId: customer.countryId
            },
            communication: { uriId: this.resolveElectronicAddress('buyer', customer.electronicAddress, customer.email) },
            taxRegistrations: this.resolveTaxRegistrations(invoice, customer.vatNumber, taxNumber)
        };
    }

    /**
     * Resolves whom to contact at the customer, as the seller of a self-billed invoice.
     * @param customer - The customer.
     * @returns The contact, or undefined without a phone and an email, which a contact states both of.
     */
    private resolveCustomerContact(customer: InvoiceAddress): CiiTradeContact | undefined {
        if (!customer.phone || !customer.email) {
            return undefined;
        }
        return {
            personName: `${customer.firstName} ${customer.lastName}`,
            telephone: { completeNumber: customer.phone },
            email: { uriId: { value: customer.email } }
        };
    }

    /**
     * Resolves the company as a party of the invoice: its seller, or the buyer of a self-billed one.
     * @param invoice - The invoice.
     * @param company - The company of the invoice's tenant.
     * @param tradeContact - Whom to contact at the company.
     * @param party - Which party the company is.
     * @returns The party.
     * @throws When the company, as the seller, has no tax number.
     */
    private resolveCompanyParty(invoice: Invoice, company: CompanyInfo, tradeContact: string, party: 'seller' | 'buyer'): CiiTradeParty {
        const seller: boolean = party === 'seller';
        if (seller && !company.taxNumber) {
            throw new InternalError('No tax number has been provided.');
        }
        // a buyer is registered by its VAT identifier alone (BT-48)
        const taxNumber: string | undefined = seller ? company.taxNumber : undefined;
        return {
            name: company.fullName,
            legalOrganization: taxNumber ? { id: taxNumber } : undefined,
            contact: {
                personName: tradeContact,
                telephone: { completeNumber: company.phone },
                email: { uriId: { value: company.email } }
            },
            address: {
                postcode: company.address.postcode,
                lineOne: `${company.address.street} ${company.address.number}`,
                city: company.address.city,
                countryId: company.address.countryId
            },
            communication: { uriId: this.resolveElectronicAddress('seller', company.electronicAddress, company.email) },
            taxRegistrations: this.resolveTaxRegistrations(invoice, company.vatNumber, taxNumber)
        };
    }

    /**
     * Resolves the tax registrations a party states.
     * @param invoice - The invoice.
     * @param vatNumber - The party's VAT identifier, if it has one.
     * @param taxNumber - The party's tax number, if it states one: a seller does, a buyer does not.
     * @returns The registrations, or undefined for none.
     */
    private resolveTaxRegistrations(
        invoice: Invoice,
        vatNumber: string | null | undefined,
        taxNumber: string | undefined
    ): CiiTaxRegistration[] | undefined {
        const taxRegistrations: CiiTaxRegistration[] = [];
        // an invoice outside the scope of VAT states no VAT identifier of either party (BR-O-02, BR-O-04)
        if (vatNumber && !this.isOutsideScopeOfVat(invoice)) {
            taxRegistrations.push({ id: { schemeId: 'VA', value: vatNumber } });
        }
        if (taxNumber) {
            taxRegistrations.push({ id: { schemeId: 'FC', value: taxNumber } });
        }
        return taxRegistrations.length > 0 ? taxRegistrations : undefined;
    }

    private isOutsideScopeOfVat(invoice: Invoice): boolean {
        return invoice.items.some(item => item.vat.categoryCode === OUTSIDE_SCOPE_OF_VAT);
    }

    private async resolveTradeLineItems(invoice: Invoice): Promise<CiiTradeLineItem[]> {
        const lineItems: CiiTradeLineItem[] = [];
        for (const [i, invoiceItem] of invoice.items.entries()) {
            // a credit is a negative quantity at a positive price (BR-27), where an item states it as
            // a negative price. The same amount either way
            const credit: boolean = invoiceItem.price < 0;
            lineItems.push({
                associatedDocument: { lineId: (i + 1).toString() },
                product: { name: invoiceItem.name },
                // as given, in fixed notation: a price and a quantity may have more decimals than an
                // amount, but no exponent
                agreement: { netPrice: { chargeAmount: NumberUtilities.new(Math.abs(invoiceItem.price)).toFixed() } },
                delivery: {
                    billedQuantity: {
                        unitCode: invoiceItem.amountUnit.code,
                        value: NumberUtilities.new(credit ? -invoiceItem.amount : invoiceItem.amount).toFixed()
                    }
                },
                settlement: {
                    tax: {
                        typeCode: 'VAT',
                        categoryCode: invoiceItem.vat.categoryCode,
                        rateApplicablePercent: this.getLineRateApplicablePercent(invoiceItem.vat)
                    },
                    summation: {
                        lineTotalAmount: this.getAmount(
                            await this.invoiceCalcService.getItemTotalPriceBeforeTax(invoiceItem, invoice.currency),
                            invoice
                        )
                    }
                }
            });
        }
        return lineItems;
    }

    /**
     * Gets an amount as the document states it: in fixed notation, with the minor units of the
     * invoice's currency.
     * @param amount - The amount, as calculated.
     * @param invoice - The invoice it is an amount of.
     * @returns The amount.
     */
    protected getAmount(amount: BigNumber, invoice: Invoice): string {
        return amount.toFixed(this.localizeService.getCurrencyMinorUnits(invoice.currency));
    }

    /**
     * Gets the rate of a VAT breakdown as the document states it, in fixed notation.
     * @param vat - The VAT of the breakdown.
     * @returns The rate, or undefined for a category stating none.
     */
    protected getBreakdownRateApplicablePercent(vat: Vat): string | undefined {
        // EN 16931 asks no rate of a breakdown outside the scope of VAT (BR-48), and a standard building on it may
        // ask for one, as XRechnung does
        return vat.categoryCode === OUTSIDE_SCOPE_OF_VAT ? undefined : NumberUtilities.new(vat.rate).toFixed();
    }

    /**
     * Gets the rate of the VAT of a line as the document states it, in fixed notation.
     * @param vat - The VAT of the line.
     * @returns The rate, or undefined for a category stating none.
     */
    private getLineRateApplicablePercent(vat: Vat): string | undefined {
        // a line outside the scope of VAT states no rate, not even 0 (BR-O-05)
        return vat.categoryCode === OUTSIDE_SCOPE_OF_VAT ? undefined : NumberUtilities.new(vat.rate).toFixed();
    }

    private resolveDateTime(value: Date, timezone: Timezone): CiiDateTime {
        return { dateTimeString: { format: '102', value: this.dateTo102(value, timezone) } };
    }

    private getCustomerName(invoice: Invoice): string {
        return invoice.customerAddressData.company && invoice.customerAddressData.companyName
            ? invoice.customerAddressData.companyName
            : `${invoice.customerAddressData.firstName} ${invoice.customerAddressData.lastName}`;
    }

    /**
     * Renders a date as EN16931 format 102 (CCYYMMDD).
     *
     * Reads the instant in the invoice's own zone rather than the machine's, so that the day in the
     * xml is the day the issuer put on the invoice - and stays that day on a server anywhere else.
     * No locale is involved: format 102 is a machine representation and has none.
     * @param value - The date to render.
     * @param timezone - The invoice's time zone, deciding which calendar day the instant falls on.
     * @returns The date as a CCYYMMDD string.
     */
    private dateTo102(value: Date, timezone: Timezone): string {
        const date: ZonedDate = getZonedDate(value, timezone);
        const month: string = (date.month + 1).toString().padStart(2, '0');
        const day: string = date.day.toString().padStart(2, '0');
        return `${date.year}${month}${day}`;
    }

    /**
     * Gets all relevant tax groups for the xml file.
     * @param invoice - The invoice to get the tax groups for.
     * @returns The tax groups for the xml.
     */
    protected async getTaxGroups(invoice: Invoice): Promise<Vat[]> {
        return await this.invoiceCalcService.getTaxGroups(invoice, false);
    }
}
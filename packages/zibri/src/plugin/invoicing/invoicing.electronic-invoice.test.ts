import { buffer } from 'node:stream/consumers';

import { afterAll, afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../../__testing__/constants';
import { companyInfoProvider } from '../../__testing__/mocks/company-info-provider.function';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../__testing__/test-server/start-test-server.function';
import { inject } from '../../di/inject.function';
import { PdfDocument } from '../../document/pdf.utilities';
import { XmlUtilities } from '../../document/xml.utilities';
import { type CurrencyCode } from '../../localization/models/currency-code.model';
import { UUIDUtilities } from '../../utilities/uuid.utilities';
import { ZibriInvoicingPlugin } from './invoicing.plugin';
import { ElectronicAddress } from './models/electronic-address.model';
import { InvoiceItem } from './models/invoice-item.model';
import { InvoiceRecipientAbbreviation } from './models/invoice-recipient-abbreviation.model';
import { InvoiceType } from './models/invoice-type.enum';
import { Invoice } from './models/invoice.model';
import { NumberInvoices } from './models/number-invoices.model';
import { Vat } from './models/vat.model';
import { CiiCrossIndustryInvoice } from './services/conformance/en16931/cii/cii-cross-industry-invoice.model';
import { CiiHeaderTradeSettlement } from './services/conformance/en16931/cii/cii-header-trade-settlement.model';
import { CiiSchemedId } from './services/conformance/en16931/cii/cii-schemed-id.model';
import { PeppolConformanceService } from './services/conformance/en16931/peppol-conformance.service';
import { XRechnungConformanceService } from './services/conformance/en16931/x-rechnung-conformance.service';
import { ZugferdConformanceService } from './services/conformance/en16931/zugferd-conformance.service';
import { InvoiceConformance } from './services/conformance/invoice-conformance-service.interface';
import { InvoicePdfService } from './services/invoice-pdf.service';

// the amounts an invoice states, in its pdf and in its electronic invoice, as EN 16931 calculates
// them: each line rounded to the currency, the VAT of each group taxed once on the group's rounded
// lines, and the totals the sums of those. And the parties its electronic invoice names. In memory,
// as nothing here depends on where invoices are stored. Whether a validator accepts the documents is
// en16931-conformance.kosit.heavy.test.ts's

/**
 * An invoice of the given items, ready to be written.
 * @param items - Its items.
 * @param currency - Its currency.
 * @returns The invoice.
 */
function invoiceOf(items: InvoiceItem[], currency: CurrencyCode = 'EUR'): Invoice {
    return {
        id: UUIDUtilities.generate(),
        tenantId: UUIDUtilities.generate(),
        // eslint-disable-next-line cspell/spellchecker
        number: '2026-GREATC-0001',
        items,
        date: new Date(),
        performanceDate: new Date(),
        dueDate: new Date(),
        customerAddressData: {
            formOfAddress: '',
            firstName: '',
            lastName: '',
            street: 'Great Street',
            number: '42',
            postcode: '12345',
            city: 'Great City',
            company: true,
            companyName: 'Great Company LLC',
            countryId: 'DE',
            email: 'info@great-company-llc.com'
        },
        textBeforeItems: [],
        textAfterItems: [],
        currency
    };
}

/**
 * An item at standard rate, a new object for its VAT each time, as items read from a data source are.
 * @param price - Its price.
 * @param rate - Its VAT rate.
 * @returns The item.
 */
function itemOf(price: number, rate: number = 19): InvoiceItem {
    return { name: 'Testing', amount: 1, amountUnit: { code: 'H87', displayName: 'Pieces' }, vat: { categoryCode: 'S', rate }, price };
}

/**
 * The electronic address the company of the tests is reached by, set by the cases about it.
 */
let companyElectronicAddress: ElectronicAddress | undefined;

// one application for the file: an application refuses a data source declared by another one the same
// file booted
let server: StartedTestServer | undefined;

beforeAll(async () => {
    server = await startTestServer({
        dataSources: [createInMemoryDataSource({ entities: [...defaultTestServerEntities, Invoice, NumberInvoices, InvoiceRecipientAbbreviation], repositories: defaultTestServerRepositories })],
        plugins: [new ZibriInvoicingPlugin()],
        providers: [
            ...defaultTestServerProviders,
            companyInfoProvider(() => ({
                name: 'Example Company',
                fullName: 'Example Company LLC',
                email: 'info@example-company.com',
                phone: '12345 67890123',
                timezone: 'Europe/Berlin',
                address: { street: 'Example street', number: '1b', postcode: '12345', city: 'Example city', countryId: 'DE' },
                taxNumber: '123/456/78910',
                vatNumber: 'DE123456789',
                ceo: 'James Smith',
                iban: 'DE75 5121 0800 1245 1261 99',
                bic: 'ABCD5F',
                electronicAddress: companyElectronicAddress
            }))
        ]
    });
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

/**
 * The XRechnung of an invoice, as written.
 * @param invoice - The invoice.
 * @returns The document.
 */
async function xRechnungOf(invoice: Invoice): Promise<CiiCrossIndustryInvoice> {
    const xml: string = await inject(XRechnungConformanceService).generateXml(invoice, 'UTC');
    return await XmlUtilities.parseFrom(CiiCrossIndustryInvoice, xml);
}

/**
 * The settlement the XRechnung of an invoice states.
 * @param invoice - The invoice.
 * @returns Its settlement, as written.
 */
async function settlementOf(invoice: Invoice): Promise<CiiHeaderTradeSettlement> {
    return (await xRechnungOf(invoice)).supplyChainTradeTransaction.settlement;
}

describe('the amounts of an invoice', () => {
    it('writes a credit line as a negative quantity at a positive price, which EN 16931 asks for, its amount unchanged', async () => {
        const lines: CiiCrossIndustryInvoice['supplyChainTradeTransaction']['lineItems']
            = (await xRechnungOf(invoiceOf([itemOf(100), itemOf(-50, 7)]))).supplyChainTradeTransaction.lineItems;

        expect(lines.map(l => [l.delivery.billedQuantity.value, l.agreement.netPrice.chargeAmount, l.settlement.summation.lineTotalAmount]))
            .toEqual([['1', '100', '100.00'], ['-1', '50', '-50.00']]);
    });

    it('refuses a Peppol line whose amount is more than 0.02 from its quantity times its price', async () => {
        companyElectronicAddress = { scheme: '9930', value: 'DE123456789' };
        const invoice: Invoice = invoiceOf([itemOf(1000)], 'JPY');
        invoice.customerAddressData.electronicAddress = { scheme: '9930', value: 'DE987654321' };
        invoice.items.push(itemOf(1000.5));

        await expect(inject(PeppolConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(
            'Peppol allows the amount of a line to be at most 0.02 from its quantity times its price (PEPPOL-EN16931-R120), '
            + 'and line 2 is 1 × 1000.5 = 1000.5 JPY, rounded to 1001.'
        );
        // the same line in an XRechnung, which has no such rule
        expect((await settlementOf(invoice)).summation.lineTotalAmount).toBe('2001');
        companyElectronicAddress = undefined;
    });

    it('taxes each group once and states one breakdown for it, with at most two decimals', async () => {
        const settlement: CiiHeaderTradeSettlement = await settlementOf(invoiceOf([itemOf(9.99), itemOf(9.99), itemOf(9.99), itemOf(10.05, 7)]));

        expect(settlement.taxes.map(t => [t.categoryCode, t.rateApplicablePercent, t.basisAmount, t.calculatedAmount])).toEqual([
            ['S', '19', '29.97', '5.69'],
            ['S', '7', '10.05', '0.70']
        ]);
        expect(settlement.summation).toEqual({
            lineTotalAmount: '40.02',
            taxBasisTotalAmount: '40.02',
            taxTotalAmount: { currency: 'EUR', value: '6.39' },
            grandTotalAmount: '46.41',
            duePayableAmount: '46.41'
        });
    });

    it('writes a line rounded, and its price as given, in fixed notation', async () => {
        const xml: string = await inject(XRechnungConformanceService).generateXml(invoiceOf([itemOf(0.0000001), itemOf(1234567.125)]), 'UTC');
        const lines: CiiCrossIndustryInvoice['supplyChainTradeTransaction']['lineItems']
            = (await XmlUtilities.parseFrom(CiiCrossIndustryInvoice, xml)).supplyChainTradeTransaction.lineItems;

        expect(lines.map(l => [l.agreement.netPrice.chargeAmount, l.settlement.summation.lineTotalAmount])).toEqual([
            ['0.0000001', '0.00'],
            ['1234567.125', '1234567.13']
        ]);
    });

    it('states an amount in a currency without minor units without decimals', async () => {
        const settlement: CiiHeaderTradeSettlement = await settlementOf(invoiceOf([itemOf(1000.5)], 'JPY'));

        expect(settlement.summation.grandTotalAmount).toBe('1191');
    });

    it('refuses an electronic invoice in a currency of more minor units than EN 16931 allows', async () => {
        await expect(inject(XRechnungConformanceService).generateXml(invoiceOf([itemOf(1)], 'KWD'), 'UTC'))
            .rejects.toThrow('EN 16931 allows amounts of at most two decimals, and KWD has 3.');
        await expect(inject(PeppolConformanceService).generateXml(invoiceOf([itemOf(1)], 'KWD'), 'UTC'))
            .rejects.toThrow('EN 16931 allows amounts of at most two decimals, and KWD has 3.');
    });

    it('refuses an invoice whose total is negative, which is a credit note', async () => {
        const invoice: Invoice = invoiceOf([itemOf(100), itemOf(-150)]);
        const message: string = 'The invoice totals -50.00 EUR before tax. An invoice cannot total less than 0, issue a credit note instead.';

        await expect(inject(XRechnungConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(message);
        await expect(inject(InvoicePdfService).generateInvoicePdf(invoice, 'en-US', 'UTC')).rejects.toThrow(message);
        // a group may still be negative, as long as the invoice is not
        const settlement: CiiHeaderTradeSettlement = await settlementOf(invoiceOf([itemOf(100), itemOf(-50, 7)]));
        expect(settlement.taxes.map(t => [t.basisAmount, t.calculatedAmount])).toEqual([['100.00', '19.00'], ['-50.00', '-3.50']]);
        expect(settlement.summation.grandTotalAmount).toBe('65.50');
    });
});

describe('the parties of an electronic invoice', () => {
    afterEach(() => {
        companyElectronicAddress = undefined;
    });

    /**
     * The electronic addresses the parties of an XRechnung are named by.
     * @param invoice - The invoice.
     * @returns The seller's and the buyer's, as written.
     */
    async function electronicAddressesOf(invoice: Invoice): Promise<(CiiSchemedId | undefined)[]> {
        const agreement: CiiCrossIndustryInvoice['supplyChainTradeTransaction']['agreement'] = (await xRechnungOf(invoice)).supplyChainTradeTransaction.agreement;
        return [agreement.seller.communication?.uriId, agreement.buyer.communication?.uriId];
    }

    it('names a party by its electronic address, and by its email without one', async () => {
        const invoice: Invoice = invoiceOf([itemOf(100)]);
        invoice.customerAddressData.electronicAddress = { scheme: '0204', value: '991-01234-44' };

        expect(await electronicAddressesOf(invoice)).toEqual([
            { schemeId: 'EM', value: 'info@example-company.com' },
            { schemeId: '0204', value: '991-01234-44' }
        ]);
    });

    it('refuses a Peppol invoice without the electronic address of either party, as Peppol names no party by email', async () => {
        const invoice: Invoice = invoiceOf([itemOf(100)]);

        await expect(inject(PeppolConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(
            'Peppol names a party by its electronic address and not by its email: provide one for the seller (CompanyInfo.electronicAddress).'
        );
        companyElectronicAddress = { scheme: '9930', value: 'DE123456789' };
        await expect(inject(PeppolConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(
            'Peppol names a party by its electronic address and not by its email: provide one for the buyer (InvoiceAddress.electronicAddress).'
        );
    });
});
describe('the performance of an electronic invoice', () => {
    it('states the day of delivery of an invoice of a day', async () => {
        const invoice: Invoice = { ...invoiceOf([itemOf(100)]), performanceDate: new Date(Date.UTC(2026, 11, 3)) };
        const document: CiiCrossIndustryInvoice = await xRechnungOf(invoice);

        expect(document.supplyChainTradeTransaction.delivery.event?.occurrence.dateTimeString.value).toBe('20261203');
        expect(document.supplyChainTradeTransaction.settlement.period).toBeUndefined();
    });

    it('states the invoicing period of an invoice of a period, and no day of delivery', async () => {
        const invoice: Invoice = {
            ...invoiceOf([itemOf(100)]),
            performancePeriod: { start: new Date(Date.UTC(2026, 11, 1)), end: new Date(Date.UTC(2026, 11, 31)) }
        };
        // Peppol writes it the same, and names the parties by electronic addresses these tests give no party
        for (const conformance of [XRechnungConformanceService, ZugferdConformanceService]) {
            const document: CiiCrossIndustryInvoice = await XmlUtilities.parseFrom(
                CiiCrossIndustryInvoice,
                await inject(conformance).generateXml(invoice, 'UTC')
            );
            expect(document.supplyChainTradeTransaction.settlement.period).toEqual({
                start: { dateTimeString: { format: '102', value: '20261201' } },
                end: { dateTimeString: { format: '102', value: '20261231' } }
            });
            expect(document.supplyChainTradeTransaction.delivery.event).toBeUndefined();
        }
    });
});

describe('the categories of VAT of an electronic invoice', () => {
    /**
     * An item of the given VAT.
     * @param vat - Its VAT.
     * @returns The item.
     */
    function itemTaxedBy(vat: Vat): InvoiceItem {
        return { name: 'Testing', amount: 1, amountUnit: { code: 'H87', displayName: 'Pieces' }, vat, price: 100 };
    }

    it('states an invoice outside the scope of VAT without a rate on its lines and without a VAT identifier, with its reason', async () => {
        const document: CiiCrossIndustryInvoice = await xRechnungOf(invoiceOf([itemTaxedBy({ categoryCode: 'O', rate: 0, exemptionReason: 'Not subject to VAT' })]));
        const transaction: CiiCrossIndustryInvoice['supplyChainTradeTransaction'] = document.supplyChainTradeTransaction;

        expect(transaction.lineItems.map(l => [l.settlement.tax.categoryCode, l.settlement.tax.rateApplicablePercent]))
            .toEqual([['O', undefined]]);
        // XRechnung states the rate of every breakdown (BR-DE-14), the one outside the scope of VAT with 0
        expect(transaction.settlement.taxes.map(t => [t.categoryCode, t.rateApplicablePercent, t.exemptionReason]))
            .toEqual([['O', '0', 'Not subject to VAT']]);
        // the tax number, but not the VAT identifier (BR-O-02)
        expect(transaction.agreement.seller.taxRegistrations?.map(r => r.id)).toEqual([{ schemeId: 'FC', value: '123/456/78910' }]);
    });

    it('states the VAT identifier of the seller of an invoice inside the scope of VAT', async () => {
        const document: CiiCrossIndustryInvoice = await xRechnungOf(invoiceOf([itemOf(100)]));

        expect(document.supplyChainTradeTransaction.agreement.seller.taxRegistrations?.map(r => r.id)).toEqual([
            { schemeId: 'VA', value: 'DE123456789' },
            { schemeId: 'FC', value: '123/456/78910' }
        ]);
    });

    it('refuses an invoice outside the scope of VAT with items of another category', async () => {
        const invoice: Invoice = invoiceOf([itemTaxedBy({ categoryCode: 'O', rate: 0, exemptionReason: 'Not subject to VAT' }), itemOf(100)]);

        await expect(inject(XRechnungConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(
            // eslint-disable-next-line cspell/spellchecker
            'The items of 2026-GREATC-0001 need to be all or none outside the scope of VAT, as EN 16931 states '
            + 'no other category beside the category O (BR-O-11).'
        );
    });

    it.each(['E', 'AE', 'K', 'G', 'O'])('refuses an item of the category %s without the reason the VAT does not apply', async categoryCode => {
        const invoice: Invoice = invoiceOf([itemTaxedBy({ categoryCode, rate: 0 })]);

        await expect(inject(XRechnungConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(
            // eslint-disable-next-line cspell/spellchecker
            `Item 1 of 2026-GREATC-0001 needs an exemptionReason, as EN 16931 states why the VAT of the category ${categoryCode} does not apply.`
        );
    });

    it('states no reason for a category the VAT applies to, even when the item has one', async () => {
        const settlement: CiiHeaderTradeSettlement = await settlementOf(invoiceOf([itemTaxedBy({ categoryCode: 'Z', rate: 0, exemptionReason: 'Zero rated' })]));

        expect(settlement.taxes.map(t => [t.categoryCode, t.rateApplicablePercent, t.exemptionReason])).toEqual([['Z', '0', undefined]]);
    });
});

describe('a self-billed electronic invoice', () => {
    /**
     * A self-billed invoice of one item: issued by the company for what it buys of the customer.
     * @param type - Whether it is an invoice or a credit note.
     * @returns The invoice.
     */
    function selfBilledOf(type: InvoiceType = InvoiceType.INVOICE): Invoice {
        const invoice: Invoice = { ...invoiceOf([itemOf(100)]), type, selfBilled: true };
        invoice.customerAddressData = {
            ...invoice.customerAddressData,
            firstName: 'Ada',
            lastName: 'Lovelace',
            phone: '0123 456789',
            vatNumber: 'DE987654321',
            taxNumber: '987/654/32109',
            iban: 'DE02 1005 0000 0054 5404 02',
            // eslint-disable-next-line cspell/spellchecker
            bic: 'BELADEBEXXX'
        };
        return invoice;
    }

    it('states a self-billed invoice by 389 and its credit note by 261, with the customer as the seller, paid to their account', async () => {
        const document: CiiCrossIndustryInvoice = await xRechnungOf(selfBilledOf());
        const { agreement, settlement } = document.supplyChainTradeTransaction;

        expect(document.exchangedDocument.typeCode).toBe('389');
        expect((await xRechnungOf(selfBilledOf(InvoiceType.CREDIT_NOTE))).exchangedDocument.typeCode).toBe('261');
        expect(agreement.seller).toMatchObject({
            name: 'Great Company LLC',
            legalOrganization: { id: '987/654/32109' },
            contact: { personName: 'Ada Lovelace', telephone: { completeNumber: '0123 456789' } },
            communication: { uriId: { schemeId: 'EM', value: 'info@great-company-llc.com' } }
        });
        expect(agreement.seller.taxRegistrations?.map(r => r.id)).toEqual([
            { schemeId: 'VA', value: 'DE987654321' },
            { schemeId: 'FC', value: '987/654/32109' }
        ]);
        // the company as the buyer, by its VAT identifier alone
        expect(agreement.buyer).toMatchObject({ name: 'Example Company LLC', contact: { personName: 'James Smith' } });
        expect(agreement.buyer.taxRegistrations?.map(r => r.id)).toEqual([{ schemeId: 'VA', value: 'DE123456789' }]);
        expect(settlement.paymentMeans).toEqual({
            typeCode: '58',
            account: { iban: 'DE02 1005 0000 0054 5404 02' },
            // eslint-disable-next-line cspell/spellchecker
            institution: { bic: 'BELADEBEXXX' }
        });
    });

    it('states the VAT identifier of the customer as the buyer of an invoice', async () => {
        const invoice: Invoice = invoiceOf([itemOf(100)]);
        invoice.customerAddressData.vatNumber = 'DE987654321';

        const document: CiiCrossIndustryInvoice = await xRechnungOf(invoice);

        expect(document.supplyChainTradeTransaction.agreement.buyer.taxRegistrations?.map(r => r.id))
            .toEqual([{ schemeId: 'VA', value: 'DE987654321' }]);
        expect(document.exchangedDocument.typeCode).toBe('380');
    });

    it('states no contact of a customer without a phone in a ZUGFeRD invoice, and refuses an XRechnung without one', async () => {
        const invoice: Invoice = selfBilledOf();
        invoice.customerAddressData.phone = null;

        const xml: string = await inject(ZugferdConformanceService).generateXml(invoice, 'UTC');

        expect((await XmlUtilities.parseFrom(CiiCrossIndustryInvoice, xml)).supplyChainTradeTransaction.agreement.seller.contact).toBeUndefined();
        await expect(inject(XRechnungConformanceService).generateXml(invoice, 'UTC')).rejects.toThrow(
            // eslint-disable-next-line cspell/spellchecker
            'The customer of the self-billed 2026-GREATC-0001 is its seller, whom an XRechnung states a phone and an email to '
            + 'contact of: provide both (invoice.customerAddressData.phone and .email).'
        );
    });

    it('refuses a self-billed Peppol invoice, which Peppol exchanges by its Self-Billing BIS rather than BIS Billing', async () => {
        await expect(inject(PeppolConformanceService).generateXml(selfBilledOf(), 'UTC')).rejects.toThrow(
            // eslint-disable-next-line cspell/spellchecker
            'Peppol BIS Billing has no self-billed invoice, and 2026-GREATC-0001 is one: Peppol exchanges them by its '
            + 'Self-Billing BIS, which the plugin does not write. Use x-rechnung or zugferd for it.'
        );
    });

    it('refuses a self-billed invoice whose customer has no VAT or tax number, or no IBAN to be paid to', async () => {
        const unidentified: Invoice = selfBilledOf();
        unidentified.customerAddressData.vatNumber = null;
        unidentified.customerAddressData.taxNumber = null;
        const withoutIban: Invoice = selfBilledOf();
        withoutIban.customerAddressData.iban = null;

        await expect(inject(ZugferdConformanceService).generateXml(unidentified, 'UTC')).rejects.toThrow(
            // eslint-disable-next-line cspell/spellchecker
            'The customer of the self-billed 2026-GREATC-0001 is its seller, which EN 16931 identifies by its VAT or tax number: '
            + 'provide one (invoice.customerAddressData.vatNumber or .taxNumber), and the tax number for items outside the scope of VAT.'
        );
        await expect(inject(ZugferdConformanceService).generateXml(withoutIban, 'UTC')).rejects.toThrow(
            // eslint-disable-next-line cspell/spellchecker
            'The self-billed 2026-GREATC-0001 is paid to its customer: provide their iban (invoice.customerAddressData.iban).'
        );
    });
});

describe('the pdf carrying an electronic invoice', () => {
    /**
     * The pdf of an invoice of one item, carrying the electronic invoice of the given conformance.
     * @param conformance - The conformance.
     * @returns The pdf, as it is written to a file.
     */
    async function pdfOf(conformance: InvoiceConformance): Promise<string> {
        companyElectronicAddress = { scheme: '9930', value: 'DE123456789' };
        const invoice: Invoice = invoiceOf([itemOf(100)]);
        invoice.customerAddressData.electronicAddress = { scheme: '9930', value: 'DE987654321' };
        const doc: PdfDocument = await inject(InvoicePdfService).generateInvoicePdf(invoice, 'en-US', 'UTC', conformance);
        doc.end();
        const pdf: Buffer = await buffer(doc);
        companyElectronicAddress = undefined;
        // the xml is compressed, the metadata and the dictionaries are not
        return pdf.toString('latin1');
    }

    it('writes a zugferd invoice as a ZUGFeRD / Factur-X PDF/A-3 of profile EN 16931, carrying the xml as factur-x.xml', async () => {
        const pdf: string = await pdfOf('zugferd');

        expect(pdf).toContain('<pdfaid:part>3</pdfaid:part>');
        expect(pdf).toContain('<pdfaid:conformance>B</pdfaid:conformance>');
        expect(pdf).toContain('/F (factur-x.xml)');
        expect(pdf).toContain('/AFRelationship /Alternative');
        expect(pdf).toContain('/Subtype /text#2Fxml');
        expect(pdf).toContain('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>');
        expect(pdf).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>');
    });

    // the pdf of an XRechnung as a ZUGFeRD invoice of profile XRECHNUNG, with xRechnungPdfFormat 'zugferd', is
    // invoicing.archive.cases.ts's, and Mustang's of en16931-conformance.mustang.heavy.test.ts
    it.each(['peppol', 'x-rechnung'])('attaches the xml of a %s invoice as invoice.xml, without ZUGFeRD by default', async conformance => {
        const pdf: string = await pdfOf(conformance);

        expect(pdf).toContain('/F (invoice.xml)');
        expect(pdf).not.toContain('/AFRelationship /Alternative');
        expect(pdf).not.toContain('fx:ConformanceLevel');
    });
});
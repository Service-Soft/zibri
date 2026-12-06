import { afterAll, beforeAll, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../../../__testing__/constants';
import { companyInfoProvider } from '../../../__testing__/mocks/company-info-provider.function';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../../__testing__/test-server/start-test-server.function';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { defineProvider } from '../../../di/models/di-provider.model';
import { type PdfDocumentDefinition } from '../../../document/pdf.utilities';
import { defineDateFormat } from '../../../localization/define-date-format.function';
import { type LocaleCode } from '../../../localization/models/locale-code.model';
import { type LocaleConfiguration } from '../../../localization/models/localize-options.model';
import { UUIDUtilities } from '../../../utilities/uuid.utilities';
import { ZibriInvoicingPlugin } from '../invoicing.plugin';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../invoicing.tokens';
import { InvoiceRecipientAbbreviation } from '../models/invoice-recipient-abbreviation.model';
import { InvoiceType } from '../models/invoice-type.enum';
import { Invoice } from '../models/invoice.model';
import { type InvoicingOptionsInput } from '../models/invoicing-options-input.model';
import { NumberInvoices } from '../models/number-invoices.model';
import { type InvoiceConformanceServiceInterface } from './conformance/invoice-conformance-service.interface';
import { type InvoiceCalcServiceInterface } from './invoice-calc-service.interface';
import { InvoicePdfService } from './invoice-pdf.service';

/**
 * The pdf service, answering the document a pdf is written from, whose texts the cases read.
 */
class InspectedInvoicePdfService extends InvoicePdfService {
    async resolveDefinitionText(invoice: Invoice, locale: LocaleCode): Promise<string> {
        const definition: PdfDocumentDefinition = await this.generateInvoiceDocumentDefinition(invoice, undefined, locale, 'UTC');
        return JSON.stringify(definition);
    }
}

const ENGLISH: LocaleConfiguration = {
    currencyCode: 'USD',
    defaultDateFormat: defineDateFormat('MM/DD/YYYY'),
    defaultDateTimeFormat: defineDateFormat('MM/DD/YYYY h:mm A'),
    defaultTimeFormat: defineDateFormat('h:mm A')
};

const GERMAN: LocaleConfiguration = {
    currencyCode: 'EUR',
    defaultDateFormat: defineDateFormat('DD.MM.YYYY'),
    defaultDateTimeFormat: defineDateFormat('DD.MM.YYYY HH:mm'),
    defaultTimeFormat: defineDateFormat('HH:mm')
};

// the space Intl puts between an amount and the symbol of its currency written after it
const NBSP: string = '\u00A0';

// the application sets the label of the due date, in German
const invoicingOptions: InvoicingOptionsInput = { dueDateLabel: 'Zahlbar bis' };

const invoice: Invoice = {
    id: UUIDUtilities.generate(),
    tenantId: UUIDUtilities.generate(),
    number: '2026-EXAM-01',
    items: [{ name: 'Testing', amount: 1, amountUnit: { code: 'H87', displayName: 'Pieces' }, vat: { categoryCode: 'S', rate: 19 }, price: 100 }],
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
    currency: 'EUR'
};

let server: StartedTestServer | undefined;
let service: InspectedInvoicePdfService;

beforeAll(async () => {
    server = await startTestServer({
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, Invoice, NumberInvoices, InvoiceRecipientAbbreviation],
                repositories: defaultTestServerRepositories
            })
        ],
        plugins: [new ZibriInvoicingPlugin()],
        providers: [
            ...defaultTestServerProviders,
            defineProvider({ token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT, useValue: invoicingOptions }),
            defineProvider({
                token: ZIBRI_DI_TOKENS.LOCALIZE_OPTIONS_INPUT,
                useValue: { defaultLocale: 'en-US', supportedLocales: { 'en-US': ENGLISH, de: GERMAN } }
            }),
            companyInfoProvider(() => ({
                name: 'Example Company',
                fullName: 'Example Company LLC',
                email: 'info@example-company.com',
                phone: '12345 67890123',
                timezone: 'Europe/Berlin',
                address: { street: 'Example street', number: '1b', postcode: '12345', city: 'Example city', countryId: 'DE' },
                taxNumber: '340/5749/5554',
                ceo: 'Jane Example',
                iban: 'DE89370400440532013000'
            }))
        ]
    });
    service = new InspectedInvoicePdfService(
        inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS),
        inject<InvoiceCalcServiceInterface<Invoice>>(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CALC_SERVICE),
        inject<InvoiceConformanceServiceInterface<Invoice>[]>(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CONFORMANCE_SERVICES),
        inject(ZIBRI_DI_TOKENS.LOCALIZE_SERVICE),
        inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.COMPANY_INFO_SERVICE)
    );
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

it('prints the texts of the plugin in the locale of the pdf, and a text the application sets as it is', async () => {
    const german: string = await service.resolveDefinitionText(invoice, 'de');
    for (const text of ['"Rechnung"', 'Rechnungs-Nr.', 'Geschäftsführung: Jane Example', 'Steuernummer: 340/5749/5554', 'Bankverbindung:', 'Zahlbar bis']) {
        expect(german).toContain(text);
    }
    expect(german).not.toContain('Invoice-No.');

    const english: string = await service.resolveDefinitionText(invoice, 'en-US');
    for (const text of ['"Invoice"', 'Invoice-No.', 'CEO: Jane Example', 'Tax number: 340/5749/5554', 'Bank details:', 'Zahlbar bis']) {
        expect(english).toContain(text);
    }
});
it('prints the amounts of a credit note negative, without a due date and without the notice of the number', async () => {
    const creditNote: Invoice = {
        ...invoice,
        id: UUIDUtilities.generate(),
        number: '2026-EXAM-01-C1',
        type: InvoiceType.CREDIT_NOTE,
        precedingInvoices: [{ number: invoice.number, date: invoice.date }]
    };

    const german: string = await service.resolveDefinitionText(creditNote, 'de');

    // the price, the total of the item, the total before tax, the tax and the total after it
    for (const amount of ['-100,00', '-19,00', '-119,00'].map(a => `${a}${NBSP}€`)) {
        expect(german).toContain(amount);
    }
    expect(german).not.toContain('Zahlbar bis');
    expect(german).not.toContain('Bitte bei Zahlung');
    // what an invoice prints of the same
    const ofInvoice: string = await service.resolveDefinitionText(invoice, 'de');
    expect(ofInvoice).toContain('Bitte bei Zahlung');
    expect(ofInvoice).not.toContain('-100,00');
});
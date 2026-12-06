import { StartedTestContainer } from 'testcontainers';
import { createInMemoryDataSource } from 'zibri-testing';

import { companyInfoProvider } from '../../../../../__testing__/mocks/company-info-provider.function';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders } from '../../../../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../../../../__testing__/test-server/start-test-server.function';
import { defineProvider } from '../../../../../di/models/di-provider.model';
import { type CurrencyCode } from '../../../../../localization/models/currency-code.model';
import { UUIDUtilities } from '../../../../../utilities/uuid.utilities';
import { ZibriInvoicingPlugin } from '../../../invoicing.plugin';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../../../invoicing.tokens';
import { ElectronicAddress } from '../../../models/electronic-address.model';
import { InvoiceItem } from '../../../models/invoice-item.model';
import { InvoiceRecipientAbbreviation } from '../../../models/invoice-recipient-abbreviation.model';
import { InvoiceType } from '../../../models/invoice-type.enum';
import { Invoice } from '../../../models/invoice.model';
import { NumberInvoices } from '../../../models/number-invoices.model';

// The invoices the validators check the electronic invoices of the plugin with, and the application writing them:
// en16931-conformance.kosit.heavy.test.ts checks their xml, en16931-conformance.mustang.heavy.test.ts the pdfs
// carrying it.

/**
 * The image the validators run in. A JDK rather than a JRE, for `jar` to unpack the KoSIT configuration with.
 */
export const VALIDATOR_IMAGE: string = 'eclipse-temurin:21.0.12_8-jdk-noble';

/**
 * An item, a new object for its VAT each time, as items read from a data source are.
 * @param price - Its price.
 * @param vat - Its VAT.
 * @param amount - How many of it.
 * @returns The item.
 */
function itemOf(price: number, vat: InvoiceItem['vat'] = { categoryCode: 'S', rate: 19 }, amount: number = 1): InvoiceItem {
    return { name: 'Consulting', amount, amountUnit: { code: 'HUR', displayName: 'Hours' }, vat: { ...vat }, price };
}

/**
 * An invoice of the given items, with everything else EN 16931 asks of one.
 * @param items - Its items.
 * @param buyerElectronicAddress - The address the customer receives electronic invoices at, if any.
 * @param currency - Its currency.
 * @returns The invoice.
 */
function invoiceOf(items: InvoiceItem[], buyerElectronicAddress: ElectronicAddress | undefined, currency: CurrencyCode = 'EUR'): Invoice {
    return {
        id: UUIDUtilities.generate(),
        tenantId: UUIDUtilities.generate(),
        // eslint-disable-next-line cspell/spellchecker
        number: '2026-GREATC-0001',
        items,
        date: new Date(Date.UTC(2026, 9, 16)),
        performanceDate: new Date(Date.UTC(2026, 9, 15)),
        dueDate: new Date(Date.UTC(2026, 9, 30)),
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
            email: 'info@great-company-llc.com',
            electronicAddress: buyerElectronicAddress
        },
        textBeforeItems: [],
        textAfterItems: [],
        currency
    };
}

/**
 * Gets the invoices checked, by a name their files are told apart by.
 * @param buyer - The address the customer receives electronic invoices at, if any.
 * @param yenPrice - The price of the invoice in yen.
 * @returns The invoices.
 */
export function getValidatedInvoices(buyer: ElectronicAddress | undefined, yenPrice: number): Record<string, Invoice> {
    // positive amounts, which type code 381 says are credited, and the invoice it corrects
    const creditNote: Invoice = {
        ...invoiceOf([itemOf(100), itemOf(50, { categoryCode: 'S', rate: 7 })], buyer),
        // eslint-disable-next-line cspell/spellchecker
        number: '2026-GREATC-0001-C1',
        type: InvoiceType.CREDIT_NOTE,
        // eslint-disable-next-line cspell/spellchecker
        precedingInvoices: [{ number: '2026-GREATC-0001', date: new Date(Date.UTC(2026, 9, 1)) }]
    };
    return {
        // the VAT of each line would be 1.8981, rounded 1.90 and 5.70 all told, where the group's is 5.69
        'mixed-rates': invoiceOf([itemOf(9.99), itemOf(9.99), itemOf(9.99), itemOf(10.05, { categoryCode: 'S', rate: 7 })], buyer),
        'fractional-quantity': invoiceOf(
            [itemOf(50, { categoryCode: 'S', rate: 19 }, 4.752136), itemOf(90, { categoryCode: 'S', rate: 19 }, 4)],
            buyer
        ),
        'tax-exempt': invoiceOf([itemOf(90, { categoryCode: 'E', rate: 0, exemptionReason: '§19 small business' }, 4)], buyer),
        // no rate and no VAT identifier of the seller, who has one
        'outside-scope': invoiceOf([itemOf(90, { categoryCode: 'O', rate: 0, exemptionReason: 'Not subject to VAT' }, 4)], buyer),
        'credit-line': invoiceOf([itemOf(100), itemOf(-50, { categoryCode: 'S', rate: 7 })], buyer),
        // an invoicing period (BG-14) rather than a day of delivery
        'performance-period': {
            ...invoiceOf([itemOf(100)], buyer),
            performancePeriod: { start: new Date('2026-11-01T00:00:00.000+01:00'), end: new Date('2026-11-30T00:00:00.000+01:00') }
        },
        'credit-note': creditNote,
        yen: invoiceOf([itemOf(yenPrice)], buyer, 'JPY'),
        // type code 389, the customer as the seller, paid to their account
        'self-billed-invoice': selfBilledOf(invoiceOf([itemOf(100), itemOf(50, { categoryCode: 'S', rate: 7 })], buyer)),
        // type code 261
        'self-billed-credit-note': selfBilledOf(creditNote),
        // the seller identified by its tax number alone, as it states no VAT identifier (BR-O-02, BR-CO-26)
        'self-billed-outside-scope': selfBilledOf(
            invoiceOf([itemOf(90, { categoryCode: 'O', rate: 0, exemptionReason: 'Not subject to VAT' })], buyer)
        )
    };
}

/**
 * Makes an invoice self-billed: issued by the company for what it buys of the customer, who has everything EN 16931
 * and its standards ask of a seller.
 * @param invoice - The invoice.
 * @returns The self-billed invoice.
 */
function selfBilledOf(invoice: Invoice): Invoice {
    return {
        ...invoice,
        selfBilled: true,
        customerAddressData: {
            ...invoice.customerAddressData,
            firstName: 'Ada',
            lastName: 'Lovelace',
            phone: '0123 456789',
            vatNumber: 'DE987654321',
            taxNumber: '987/654/32109',
            iban: 'DE02100500000054540402',
            // eslint-disable-next-line cspell/spellchecker
            bic: 'BELADEBEXXX'
        }
    };
}

/**
 * Starts the application writing the invoices, of a company with everything EN 16931 and its standards ask of one.
 * @returns The started application.
 */
export async function startValidationTestServer(): Promise<StartedTestServer> {
    return await startTestServer({
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, Invoice, NumberInvoices, InvoiceRecipientAbbreviation],
                repositories: defaultTestServerRepositories
            })
        ],
        plugins: [new ZibriInvoicingPlugin()],
        providers: [
            ...defaultTestServerProviders,
            // the pdf of an XRechnung as a ZUGFeRD invoice, which Mustang checks
            defineProvider({ token: ZIBRI_INVOICING_PLUGIN_DI_TOKENS.OPTIONS_INPUT, useValue: { xRechnungPdfFormat: 'zugferd' } }),
            companyInfoProvider(() => ({
                name: 'Example Company',
                fullName: 'Example Company LLC',
                email: 'info@example-company.com',
                phone: '12345 67890123',
                timezone: 'Europe/Berlin',
                address: { street: 'Example street', number: '1b', postcode: '12345', city: 'Example city', countryId: 'DE' },
                taxNumber: '123/456/78910',
                vatNumber: 'DE123456789',
                electronicAddress: { scheme: '9930', value: 'DE123456789' },
                ceo: 'James Smith',
                iban: 'DE75512108001245126199',
                // eslint-disable-next-line cspell/spellchecker
                bic: 'ABCDDEFFXXX'
            }))
        ]
    });
}

/**
 * Runs a command in a validator's container.
 * @param validator - The container, if it started.
 * @param command - The command, run by a shell.
 * @param isValidation - Whether the command is a validation, which exits with a code saying what it found: the
 * report says what and why, so only a negative code is a failure.
 * @returns What it wrote.
 * @throws When it fails.
 */
export async function runInValidator(
    validator: StartedTestContainer | undefined,
    command: string,
    isValidation: boolean = false
): Promise<string> {
    if (validator == undefined) {
        throw new Error('The validator did not start.');
    }
    const { output, exitCode } = await validator.exec(['sh', '-c', command]);
    if (isValidation ? exitCode < 0 : exitCode !== 0) {
        throw new Error(`"${command}" exited with ${exitCode}:\n${output}`);
    }
    return output;
}
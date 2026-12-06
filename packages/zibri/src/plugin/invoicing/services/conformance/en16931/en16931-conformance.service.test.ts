import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';

import { TestTimeouts } from '../../../../../__testing__/constants';
import { StartedTestServer } from '../../../../../__testing__/test-server/start-test-server.function';
import { inject } from '../../../../../di/inject.function';
import { XmlUtilities } from '../../../../../document/xml.utilities';
import { Invoice } from '../../../models/invoice.model';
import { CiiCrossIndustryInvoice } from './cii/cii-cross-industry-invoice.model';
import { getValidatedInvoices, startValidationTestServer } from './en16931-conformance.validation.cases';
import { PeppolConformanceService } from './peppol-conformance.service';
import { XRechnungConformanceService } from './x-rechnung-conformance.service';
import { ZugferdConformanceService } from './zugferd-conformance.service';

/**
 * The rates an electronic invoice states for its VAT: of each line, and of each VAT breakdown.
 */
type StatedRates = {
    /**
     * The rate of each line (BT-152), undefined where it states none.
     */
    lines: (string | undefined)[],
    /**
     * The rate of each VAT breakdown (BT-119), undefined where it states none.
     */
    breakdowns: (string | undefined)[]
};

/**
 * A format writing CII.
 */
type CiiFormat = {
    /**
     * Its name.
     */
    name: string,
    /**
     * The invoices it is checked with, as en16931-conformance.kosit.heavy.test.ts has them.
     */
    invoices: Record<string, Invoice>,
    /**
     * Generates the xml of an invoice.
     */
    generateXml: (invoice: Invoice) => Promise<string>
};

const FORMATS: CiiFormat[] = [
    {
        name: 'xrechnung',
        invoices: getValidatedInvoices(undefined, 1000.5),
        generateXml: async invoice => await inject(XRechnungConformanceService).generateXml(invoice, 'Europe/Berlin')
    },
    {
        name: 'zugferd',
        invoices: getValidatedInvoices(undefined, 1000.5),
        generateXml: async invoice => await inject(ZugferdConformanceService).generateXml(invoice, 'Europe/Berlin')
    },
    {
        name: 'peppol',
        // Peppol names the customer by their electronic address
        invoices: getValidatedInvoices({ scheme: '9930', value: 'DE987654321' }, 1001),
        generateXml: async invoice => await inject(PeppolConformanceService).generateXml(invoice, 'Europe/Berlin')
    }
];

// the rates of an invoice outside the scope of VAT, which the validators of en16931-conformance.kosit.heavy.test.ts
// and en16931-conformance.mustang.heavy.test.ts check in full: here, so test:normal sees them too
describe('the VAT rates of an invoice outside the scope of VAT', () => {
    let server: StartedTestServer | undefined;

    beforeAll(async () => {
        server = await startValidationTestServer();
    }, TestTimeouts.inMemory.start);

    afterAll(async () => {
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    /**
     * Resolves the rates the xml of the invoice outside the scope of VAT states in a format.
     * @param name - The name of the format.
     * @returns The rates.
     */
    async function resolveStatedRates(name: string): Promise<StatedRates> {
        const format: CiiFormat | undefined = FORMATS.find(f => f.name === name);
        const outsideScope: Invoice | undefined = format?.invoices['outside-scope'];
        if (format == undefined || outsideScope == undefined) {
            throw new Error(`No format ${name}, or no invoice outside the scope of VAT for it.`);
        }
        const cii: CiiCrossIndustryInvoice = await XmlUtilities.parseFrom(CiiCrossIndustryInvoice, await format.generateXml(outsideScope));
        return {
            lines: cii.supplyChainTradeTransaction.lineItems.map(line => line.settlement.tax.rateApplicablePercent),
            breakdowns: cii.supplyChainTradeTransaction.settlement.taxes.map(tax => tax.rateApplicablePercent)
        };
    }

    // a line outside the scope of VAT states no rate (BR-O-05), and EN 16931 leaves the rate of its breakdown out
    // (BR-48), which XRechnung states as 0 (BR-DE-14)
    it.each([
        ['xrechnung', { lines: [undefined], breakdowns: ['0'] }],
        ['zugferd', { lines: [undefined], breakdowns: [undefined] }],
        ['peppol', { lines: [undefined], breakdowns: [undefined] }]
    ] as const)('as %s', async (name, expected) => {
        expect(await resolveStatedRates(name)).toEqual(expected);
    });

    // a rate would charge a tax, which outside the scope of VAT is 0 (BR-O-09)
    it.each(FORMATS.map(format => [format.name] as const))('refuses an item with a rate other than 0, as %s', async name => {
        const format: CiiFormat | undefined = FORMATS.find(f => f.name === name);
        const outsideScope: Invoice | undefined = format?.invoices['outside-scope'];
        if (format == undefined || outsideScope == undefined) {
            throw new Error(`No format ${name}, or no invoice outside the scope of VAT for it.`);
        }
        const withRate: Invoice = {
            ...outsideScope,
            items: outsideScope.items.map(item => ({ ...item, vat: { ...item.vat, rate: 7 } }))
        };

        await expect(format.generateXml(withRate)).rejects.toThrow(`Item 1 of ${outsideScope.number} needs a rate of 0`);
    });
});
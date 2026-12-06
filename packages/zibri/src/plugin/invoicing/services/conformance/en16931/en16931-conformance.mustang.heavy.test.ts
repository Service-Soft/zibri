import { buffer } from 'node:stream/consumers';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { GenericContainer, StartedTestContainer } from 'testcontainers';

import { TestTimeouts } from '../../../../../__testing__/constants';
import { PinnedArtefact, PinnedArtefactUtilities } from '../../../../../__testing__/pinned-artefact.utilities';
import { StartedTestServer } from '../../../../../__testing__/test-server/start-test-server.function';
import { inject } from '../../../../../di/inject.function';
import { PdfDocument } from '../../../../../document/pdf.utilities';
import { Invoice } from '../../../models/invoice.model';
import { InvoicePdfService } from '../../invoice-pdf.service';
import { InvoiceConformance } from '../invoice-conformance-service.interface';
import { getValidatedInvoices, runInValidator, startValidationTestServer, VALIDATOR_IMAGE } from './en16931-conformance.validation.cases';

// The pdfs of the plugin carrying a ZUGFeRD / Factur-X invoice, checked by the Mustang validator, which the
// ZUGFeRD community uses as its reference: that the pdf is a PDF/A-3 (by veraPDF, which Mustang runs), that its
// metadata names the xml it carries, and that the xml follows the rules of its profile. Whether the xml follows
// EN 16931 and XRechnung by KoSIT's rules is en16931-conformance.kosit.heavy.test.ts's.

const MUSTANG: PinnedArtefact = {
    name: 'mustang.jar',
    url: 'https://repo1.maven.org/maven2/org/mustangproject/Mustang-CLI/2.26.0/Mustang-CLI-2.26.0.jar',
    sha256: '42d7868cb68264874a7b8cab4c3587b03b23ccc7cd72373da917f66758bb9736'
};

/**
 * Starting the validator and validating each pdf in a virtual machine of its own takes a while.
 */
const VALIDATION_TIMEOUT: number = 300000;

/**
 * The conformances whose pdf is a ZUGFeRD / Factur-X invoice.
 */
const FORMATS: { name: string, conformance: InvoiceConformance, invoices: Record<string, Invoice> }[] = [
    { name: 'zugferd', conformance: 'zugferd', invoices: getValidatedInvoices(undefined, 1000.5) },
    { name: 'xrechnung', conformance: 'x-rechnung', invoices: getValidatedInvoices(undefined, 1000.5) }
];

/**
 * Resolves the pdf of an invoice, as it is written to a file.
 * @param invoice - The invoice.
 * @param conformance - The electronic invoice the pdf carries.
 * @returns The pdf.
 */
async function resolvePdf(invoice: Invoice, conformance: InvoiceConformance): Promise<Buffer> {
    const doc: PdfDocument = await inject(InvoicePdfService).generateInvoicePdf(invoice, 'en-US', 'Europe/Berlin', conformance);
    doc.end();
    return await buffer(doc);
}

describe('the ZUGFeRD invoices, checked by the Mustang validator', () => {
    let server: StartedTestServer | undefined;
    let validator: StartedTestContainer | undefined;

    beforeAll(async () => {
        server = await startValidationTestServer();

        const documents: { content: Buffer, target: string }[] = [];
        for (const format of FORMATS) {
            for (const [name, invoice] of Object.entries(format.invoices)) {
                documents.push({ content: await resolvePdf(invoice, format.conformance), target: `/invoices/${format.name}/${name}.pdf` });
            }
        }

        validator = await new GenericContainer(VALIDATOR_IMAGE)
            .withCommand(['sleep', 'infinity'])
            .withCopyFilesToContainer([{ source: await PinnedArtefactUtilities.resolve(MUSTANG, 'zibri-mustang-validator'), target: '/validation/mustang.jar' }])
            .withCopyContentToContainer(documents)
            .start();

        for (const format of FORMATS) {
            await runInValidator(validator, `mkdir -p /reports/${format.name}`);
            for (const name of Object.keys(format.invoices)) {
                // the report goes to the standard output, the log to the standard error
                await runInValidator(
                    validator,
                    'java -jar /validation/mustang.jar --action validate --no-notices '
                    + `--source /invoices/${format.name}/${name}.pdf > /reports/${format.name}/${name}.xml`,
                    true
                );
            }
        }
    }, VALIDATION_TIMEOUT);

    afterAll(async () => {
        await validator?.stop();
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    describe.each(FORMATS.map(f => [f.name, Object.keys(f.invoices)] as const))('%s', (format, names) => {
        it.each(names)('accepts the pdf of the invoice "%s", with no error', async name => {
            const report: string = await runInValidator(validator, `cat /reports/${format}/${name}.xml`);

            // every error, with what it concerns, so a failure says what to fix
            const errors: string[] = [...report.matchAll(/<error\b([^>]*)>([\S\s]*?)<\/error>/g)]
                .map(([, attributes = '', text]) => `${/type=["']([^"']*)["']/.exec(attributes)?.[1] ?? 'no type'}: ${text?.trim() ?? ''}`);
            // the summary of the whole document is the last, after those of its pdf and its xml
            const summaries: string[] = [...report.matchAll(/<summary\s+status=["']([^"']*)["']/g)].map(([, status = '']) => status);
            expect({ status: summaries.at(-1), errors }).toEqual({ status: 'valid', errors: [] });
        });
    });
});
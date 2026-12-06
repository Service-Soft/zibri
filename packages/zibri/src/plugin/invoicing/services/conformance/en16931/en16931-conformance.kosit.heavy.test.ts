import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { GenericContainer, StartedTestContainer } from 'testcontainers';

import { TestTimeouts } from '../../../../../__testing__/constants';
import { PinnedArtefact, PinnedArtefactUtilities } from '../../../../../__testing__/pinned-artefact.utilities';
import { StartedTestServer } from '../../../../../__testing__/test-server/start-test-server.function';
import { inject } from '../../../../../di/inject.function';
import { Invoice } from '../../../models/invoice.model';
import { getValidatedInvoices, runInValidator, startValidationTestServer, VALIDATOR_IMAGE } from './en16931-conformance.validation.cases';
import { PeppolConformanceService } from './peppol-conformance.service';
import { XRechnungConformanceService } from './x-rechnung-conformance.service';
import { ZugferdConformanceService } from './zugferd-conformance.service';

// The electronic invoices of the plugin, checked by the validator KoSIT publishes for XRechnung, the one
// German authorities check what they receive with: EN 16931's rules and XRechnung's for an XRechnung,
// EN 16931's alone for a ZUGFeRD invoice, EN 16931's and Peppol's for a Peppol invoice. KoSIT's Peppol
// configuration covers UBL only and the plugin writes CII, so Peppol's rules for CII are compiled from
// OpenPeppol's sources here. Whether the pdf carrying an invoice is a ZUGFeRD invoice is
// en16931-conformance.mustang.heavy.test.ts's.

const ARTIFACTS: PinnedArtefact[] = [
    {
        name: 'validator.jar',
        url: 'https://github.com/itplr-kosit/validator/releases/download/v1.6.3/validator-1.6.3-standalone.jar',
        sha256: '799e64befca97d4080e03608c80b85dd5a5ecc5f4ae4f35d1116ec2855b9a7c9'
    },
    {
        name: 'xrechnung.zip',
        url: 'https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/download/v2026-08-31/xrechnung-3.0.2-validator-configuration-2026-08-31.zip',
        sha256: '2530cd107c414511c5d0462ec10f886910395abfca820db82e83d70bf01221a8'
    },
    {
        name: 'PEPPOL-EN16931-CII.sch',
        url: 'https://raw.githubusercontent.com/OpenPeppol/peppol-bis-invoice-3/v3.0.20/rules/sch/PEPPOL-EN16931-CII.sch',
        sha256: 'a15bea71add713a425f0fab0043fdd5b03d54a62d27c4252ed6d8a4863da218d'
    },
    {
        // the Schematron compiler, as XSLT run by the Saxon inside the validator
        name: 'schxslt.jar',
        url: 'https://repo1.maven.org/maven2/name/dmaus/schxslt/schxslt/1.10.1/schxslt-1.10.1.jar',
        sha256: '4f4f21edab7b37f96ad59ae12a344d3510f1092ac46b6d81a4efa0120b73cb58'
    }
];

/**
 * Where the XRechnung configuration is unpacked, which the Peppol scenario reads its schema and the
 * rules of EN 16931 from as well.
 */
const REPOSITORY: string = '/validation/repository';

/**
 * The scenario checking a Peppol invoice written as CII, laid out like the scenarios of KoSIT's own
 * configurations.
 */
const PEPPOL_CII_SCENARIOS: string = `<?xml version="1.0" encoding="UTF-8"?>
<scenarios xmlns="http://www.xoev.de/de/validator/framework/1/scenarios" frameworkVersion="1.0.0">
  <name>Peppol BIS Billing 3.0 (CII)</name>
  <author>zibri</author>
  <date>2026-10-16</date>
  <description>
    <p>The rules of EN 16931 of the XRechnung configuration, and Peppol's rules for CII of peppol-bis-invoice-3 v3.0.20.</p>
  </description>
  <scenario>
    <name>Peppol BIS Billing 3.0 (CII)</name>
    <description>
      <p>Validates UN/CEFACT XML (SCRDM - CII uncoupled) version D16B.</p>
    </description>
    <namespace prefix="rsm">urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100</namespace>
    <namespace prefix="ram">urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100</namespace>
    <namespace prefix="rep">http://www.xoev.de/de/validator/varl/1</namespace>
    <match>exists(/rsm:CrossIndustryInvoice[rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID/text() = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0'])</match>
    <validateWithXmlSchema>
      <resource>
        <name>XML Schema for UN/CEFACT XML (SCRDM - CII uncoupled)</name>
        <location>resources/cii/16b/xsd/CrossIndustryInvoice_100pD16B.xsd</location>
      </resource>
    </validateWithXmlSchema>
    <validateWithSchematron>
      <resource>
        <name>Schematron rules for EN16931 (CII)</name>
        <location>resources/cii/16b/xsl/EN16931-CII-validation.xsl</location>
      </resource>
    </validateWithSchematron>
    <validateWithSchematron>
      <resource>
        <name>Schematron rules for Peppol BIS Billing 3.0 (CII)</name>
        <location>peppol/PEPPOL-EN16931-CII.xsl</location>
      </resource>
    </validateWithSchematron>
    <createReport>
      <resource>
        <name>Validation report for Peppol BIS Billing 3.0 (CII)</name>
        <location>resources/xrechnung-report.xsl</location>
      </resource>
    </createReport>
    <acceptMatch>/rep:report/rep:assessment[1]/rep:accept[1]</acceptMatch>
  </scenario>
  <noScenarioReport>
    <resource>
      <name>Default Report</name>
      <location>resources/default-report.xsl</location>
    </resource>
  </noScenarioReport>
</scenarios>
`;

/**
 * The electronic invoice formats the plugin writes, and the scenarios each is checked by.
 */
const FORMATS: { name: string, scenarios: string, invoices: Record<string, Invoice>, generateXml: (invoice: Invoice) => Promise<string> }[] = [
    {
        name: 'xrechnung',
        scenarios: `${REPOSITORY}/scenarios.xml`,
        // the customer named by their email, and a fractional yen price, which XRechnung has no rule against
        invoices: getValidatedInvoices(undefined, 1000.5),
        generateXml: async invoice => await inject(XRechnungConformanceService).generateXml(invoice, 'Europe/Berlin')
    },
    {
        // ZUGFeRD / Factur-X of profile EN 16931, which KoSIT's configuration checks by EN 16931's rules alone
        name: 'zugferd',
        scenarios: `${REPOSITORY}/scenarios.xml`,
        invoices: getValidatedInvoices(undefined, 1000.5),
        generateXml: async invoice => await inject(ZugferdConformanceService).generateXml(invoice, 'Europe/Berlin')
    },
    {
        name: 'peppol',
        scenarios: '/validation/peppol-cii-scenarios.xml',
        // Peppol names the customer by their electronic address only, refuses a line half a yen from its
        // quantity times its price, and a self-billed invoice, which it exchanges by another BIS - which
        // invoicing.electronic-invoice.test.ts sees it do
        invoices: Object.fromEntries(Object.entries(getValidatedInvoices({ scheme: '9930', value: 'DE987654321' }, 1001))
            .filter(([, invoice]) => invoice.selfBilled !== true)),
        generateXml: async invoice => await inject(PeppolConformanceService).generateXml(invoice, 'Europe/Berlin')
    }
];

describe('the electronic invoices, checked by the KoSIT validator', () => {
    let server: StartedTestServer | undefined;
    let validator: StartedTestContainer | undefined;

    /**
     * Runs a command in the validator's container.
     * @param command - The command, run by a shell.
     * @param countsRejections - Whether the command is a validation, which exits with the number of
     * documents it rejected: the reports say which and why, so only a negative code is a failure.
     * @returns What it wrote.
     */
    async function run(command: string, countsRejections: boolean = false): Promise<string> {
        return await runInValidator(validator, command, countsRejections);
    }

    beforeAll(async () => {
        server = await startValidationTestServer();

        const files: { source: string, target: string }[] = [];
        for (const artefact of ARTIFACTS) {
            files.push({ source: await PinnedArtefactUtilities.resolve(artefact, 'zibri-kosit-validator'), target: `/validation/${artefact.name}` });
        }
        const documents: { content: string, target: string }[] = [{ content: PEPPOL_CII_SCENARIOS, target: '/validation/peppol-cii-scenarios.xml' }];
        for (const format of FORMATS) {
            for (const [name, invoice] of Object.entries(format.invoices)) {
                documents.push({ content: await format.generateXml(invoice), target: `/invoices/${format.name}/${name}.xml` });
            }
        }

        validator = await new GenericContainer(VALIDATOR_IMAGE)
            .withCommand(['sleep', 'infinity'])
            .withCopyFilesToContainer(files)
            .withCopyContentToContainer(documents)
            .start();

        await run(`mkdir -p ${REPOSITORY} && cd ${REPOSITORY} && jar xf /validation/xrechnung.zip`);
        await run('mkdir -p /validation/schxslt && cd /validation/schxslt && jar xf /validation/schxslt.jar xslt');
        await run([
            // eslint-disable-next-line cspell/spellchecker
            `mkdir -p ${REPOSITORY}/peppol && java -cp /validation/validator.jar net.sf.saxon.Transform`,
            '-s:/validation/PEPPOL-EN16931-CII.sch',
            // eslint-disable-next-line cspell/spellchecker
            '-xsl:/validation/schxslt/xslt/2.0/pipeline-for-svrl.xsl',
            `-o:${REPOSITORY}/peppol/PEPPOL-EN16931-CII.xsl`
        ].join(' '));
        for (const format of FORMATS) {
            await run(
                `java -jar /validation/validator.jar -s ${format.scenarios} -r ${REPOSITORY} -o /reports/${format.name} /invoices/${format.name}/*.xml`,
                true
            );
        }
    }, 50000);

    afterAll(async () => {
        await validator?.stop();
        await server?.shutdown();
    }, TestTimeouts.inMemory.shutdown);

    describe.each(FORMATS.map(f => [f.name, Object.keys(f.invoices)] as const))('%s', (format, names) => {
        it.each(names)('accepts the invoice "%s", with no error', async name => {
            const report: string = await run(`cat /reports/${format}/${name}*.xml`);

            // every error, with the rule it broke, so a failure says what to fix
            const errors: string[] = [...report.matchAll(/<rep:message\b([^>]*)>([\S\s]*?)<\/rep:message>/g)]
                .filter(([, attributes]) => attributes?.includes('level="error"') === true)
                .map(([, attributes = '', text]) => `${/code="([^"]*)"/.exec(attributes)?.[1] ?? 'no code'}: ${text?.trim() ?? ''}`);
            expect({ accepted: /<rep:accept\b/.test(report), errors }).toEqual({ accepted: true, errors: [] });
        });
    });
});
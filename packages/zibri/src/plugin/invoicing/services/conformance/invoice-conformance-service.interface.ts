import { PdfDocument, PdfDocumentDefinition } from '../../../../document/pdf.utilities';
import { type XmlString } from '../../../../document/xml-string.type';
import { Timezone } from '../../../../localization/models/timezone.model';
import { Invoice as BaseInvoice } from '../../models/invoice.model';

/**
 * Defines the different conformance types.
 * Is loosely typed so that a custom string can be provided.
 */
export type InvoiceConformance = 'x-rechnung' | 'peppol' | 'zugferd' | string & {};

/**
 * Interface for a service that handles updating an invoice pdf in a way that it conforms to a certain standard like X-Rechnung.
 */
export interface InvoiceConformanceServiceInterface<Invoice extends BaseInvoice> {
    /**
     * The name of the conformance that is handled by this service.
     */
    readonly name: InvoiceConformance,
    /**
     * Updates the given pdf document definition.
     * Takes the time zone the invoice's dates are read in, so that the conforming output states the
     * same calendar days as the pdf it belongs to.
     */
    updateDocumentDefinition: (
        invoice: Invoice,
        definition: PdfDocumentDefinition,
        timezone: Timezone
    ) => void | Promise<void>,
    /**
     * Updates the given pdf document, created from the definition and not yet ended.
     */
    updateDocument: (doc: PdfDocument) => void | Promise<void>,
    /**
     * Writes the xml of the electronic invoice on its own, beside the pdf carrying it, for a standard that has one,
     * such as those of EN 16931. Archived beside the pdf of an issued invoice when there.
     */
    generateXml?: (invoice: Invoice, timezone: Timezone) => XmlString | Promise<XmlString>
}
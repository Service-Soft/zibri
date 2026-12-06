import { Injectable } from '../../../../../di/decorators/injectable.decorator';
import { InternalError } from '../../../../../error-handling/internal-error.model';
import { Invoice } from '../../../models/invoice.model';
import { Vat } from '../../../models/vat.model';
import { InvoiceConformance } from '../invoice-conformance-service.interface';
import { EN16931ConformanceService, EN16931DocumentContextId } from './en16931-conformance.service';
import { FacturXConformanceLevel } from './factur-x-conformance-level.type';

/**
 * Handles conforming to the X-Rechnung standard.
 */
@Injectable({ register: 'onUse' })
export class XRechnungConformanceService extends EN16931ConformanceService {
    override readonly name: InvoiceConformance = 'x-rechnung';
    override readonly documentContextId: EN16931DocumentContextId = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
    // initialized after the constructor of the base class, which sets the options
    override readonly facturXConformanceLevel: FacturXConformanceLevel | undefined = this.options.xRechnungPdfFormat === 'zugferd'
        ? 'XRECHNUNG'
        : undefined;

    protected override async validateInvoice(invoice: Invoice): Promise<void> {
        await super.validateInvoice(invoice);
        // an XRechnung states whom to contact at the seller, by name, phone and email (BR-DE-2, BR-DE-5 to
        // BR-DE-7), and the seller of a self-billed one is the customer
        if (invoice.selfBilled === true && (!invoice.customerAddressData.phone || !invoice.customerAddressData.email)) {
            throw new InternalError(
                `The customer of the self-billed ${invoice.number} is its seller, whom an XRechnung states a phone and an email to `
                + 'contact of: provide both (invoice.customerAddressData.phone and .email).'
            );
        }
    }

    protected override getBreakdownRateApplicablePercent(vat: Vat): string | undefined {
        // XRechnung states the rate of every breakdown (BR-DE-14), and only the one outside the scope of VAT has
        // none in EN 16931: its rate is 0, as its tax is (BR-O-09, BR-CO-17)
        return super.getBreakdownRateApplicablePercent(vat) ?? '0';
    }
}
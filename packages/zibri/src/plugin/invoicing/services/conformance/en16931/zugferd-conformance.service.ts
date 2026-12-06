import { Injectable } from '../../../../../di/decorators/injectable.decorator';
import { InvoiceConformance } from '../invoice-conformance-service.interface';
import { EN16931ConformanceService, EN16931DocumentContextId } from './en16931-conformance.service';
import { FacturXConformanceLevel } from './factur-x-conformance-level.type';

/**
 * Handles conforming to ZUGFeRD / Factur-X in its profile EN 16931: a PDF/A-3 carrying the xml of the invoice.
 */
@Injectable({ register: 'onUse' })
export class ZugferdConformanceService extends EN16931ConformanceService {
    override readonly name: InvoiceConformance = 'zugferd';
    override readonly documentContextId: EN16931DocumentContextId = 'urn:cen.eu:en16931:2017';
    override readonly facturXConformanceLevel: FacturXConformanceLevel | undefined = 'EN 16931';
}
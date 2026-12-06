/**
 * The profile of a ZUGFeRD / Factur-X invoice, the hybrid of a PDF/A-3 and the xml of its electronic invoice:
 * `'EN 16931'` for one stating EN 16931 alone, `'XRECHNUNG'` for an XRechnung.
 */
export type FacturXConformanceLevel = 'EN 16931' | 'XRECHNUNG';
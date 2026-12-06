/**
 * How the pdf of an XRechnung carries its xml: `'attachment'` attaches it as `invoice.xml`, `'zugferd'` writes the pdf as
 * a ZUGFeRD invoice of profile `XRECHNUNG`, a PDF/A-3 carrying it as `xrechnung.xml`, the alternative of its content.
 */
export type XRechnungPdfFormat = 'attachment' | 'zugferd';
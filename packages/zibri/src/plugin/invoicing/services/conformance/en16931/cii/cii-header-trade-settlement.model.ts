import { Property } from '../../../../../../entity/decorators/property.decorator';
import { XmlElement } from '../../../../../../parsing/xml/xml-element.decorator';
import { XmlNamespace } from '../../../../../../parsing/xml/xml-namespace.decorator';
import { CiiHeaderMonetarySummation } from './cii-header-monetary-summation.model';
import { CiiNamespace } from './cii-namespace.enum';
import { CiiPaymentMeans } from './cii-payment-means.model';
import { CiiPaymentTerms } from './cii-payment-terms.model';
import { CiiReferencedDocument } from './cii-referenced-document.model';
import { CiiSpecifiedPeriod } from './cii-specified-period.model';
import { CiiTradeTax } from './cii-trade-tax.model';

/**
 * How the invoice is settled.
 */
@XmlNamespace(CiiNamespace.RAM)
export class CiiHeaderTradeSettlement {
    /**
     * The currency of the invoice.
     */
    @XmlElement('InvoiceCurrencyCode')
    @Property.string()
    currency!: string;

    /**
     * How the invoice is paid.
     */
    @XmlElement('SpecifiedTradeSettlementPaymentMeans')
    @Property.object({ cls: () => CiiPaymentMeans })
    paymentMeans!: CiiPaymentMeans;

    /**
     * The taxes, one per rate.
     */
    @XmlElement('ApplicableTradeTax')
    @Property.array({ items: { type: 'object', cls: () => CiiTradeTax } })
    taxes!: CiiTradeTax[];

    /**
     * The period the invoice is for (BG-14), which the schema places between the taxes and the payment terms.
     */
    @XmlElement('BillingSpecifiedPeriod')
    @Property.object({ cls: () => CiiSpecifiedPeriod, required: false })
    period?: CiiSpecifiedPeriod;

    /**
     * When the invoice has to be paid.
     */
    @XmlElement('SpecifiedTradePaymentTerms')
    @Property.object({ cls: () => CiiPaymentTerms })
    paymentTerms!: CiiPaymentTerms;

    /**
     * The totals.
     */
    @XmlElement('SpecifiedTradeSettlementHeaderMonetarySummation')
    @Property.object({ cls: () => CiiHeaderMonetarySummation })
    summation!: CiiHeaderMonetarySummation;

    /**
     * The preceding invoice, such as the one a credit note corrects (BG-3).
     */
    @XmlElement('InvoiceReferencedDocument')
    @Property.object({ cls: () => CiiReferencedDocument, required: false })
    invoiceReference?: CiiReferencedDocument;
}
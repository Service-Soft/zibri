import { Property } from '../../../entity/decorators/property.decorator';
import { BigNumber } from '../../../utilities/number.utilities';

/**
 * What an invoice or a credit note totals, as the calc service computes it and its pdf prints it, positive for a credit
 * note as well.
 */
export class InvoiceTotals {
    /**
     * The total of the items before tax, each line rounded to the minor units of the currency.
     */
    @Property.number({ format: 'bignumber' })
    totalBeforeTax!: BigNumber;

    /**
     * The tax, the one of each group of the same VAT rounded once.
     */
    @Property.number({ format: 'bignumber' })
    totalTax!: BigNumber;

    /**
     * The total after tax, the sum of both.
     */
    @Property.number({ format: 'bignumber' })
    totalAfterTax!: BigNumber;
}
import { Property } from '../../../entity/decorators/property.decorator';

/**
 * The period the items of an invoice were or will be done in, such as the month a monthly invoice is for: the
 * Leistungszeitraum of § 14 UStG, and the invoicing period of EN 16931 (BG-14).
 */
export class InvoicePerformancePeriod {
    /**
     * The first day of the period.
     */
    @Property.date()
    start!: Date;

    /**
     * The last day of the period, on or after its start.
     */
    @Property.date()
    end!: Date;
}
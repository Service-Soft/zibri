import { BaseTenantEntity } from '../../../entity/base-tenant-entity.model';
import { Entity } from '../../../entity/decorators/entity.decorator';
import { Property } from '../../../entity/decorators/property.decorator';
import { RecurringInvoice } from './recurring-invoice.model';

/**
 * A period a recurring invoice billed, and the invoice it billed it by. Stored by `ZibriInvoicingPlugin` beside
 * `RecurringInvoice`.
 */
// the record of a period apart from its invoice, so that deleting the draft does not have the period billed again
@Entity({ allowOrphan: true, uniques: [['recurringInvoiceId', 'occurrenceOn']] })
export class RecurringInvoiceOccurrence extends BaseTenantEntity() {
    /**
     * The id of the recurring invoice.
     */
    @Property.string({ format: 'uuid' })
    recurringInvoiceId!: string;

    /**
     * The first day of the period.
     */
    @Property.date()
    occurrenceOn!: Date;

    /**
     * The id of the invoice that billed it.
     */
    @Property.string({ format: 'uuid' })
    invoiceId!: string;

    /**
     * When it was billed.
     */
    @Property.date({ default: () => new Date() })
    createdAt!: Date;

    /**
     * The recurring invoice.
     */
    @Property.manyToOne({ target: () => RecurringInvoice, joinColumn: 'recurringInvoiceId', inverseSide: 'occurrences' })
    recurringInvoice?: RecurringInvoice;
}
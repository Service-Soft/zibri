import { BaseTenantEntity } from '../../../entity/base-tenant-entity.model';
import { Entity } from '../../../entity/decorators/entity.decorator';
import { Property } from '../../../entity/decorators/property.decorator';
import { type CurrencyCode, currencyCodeEnum } from '../../../localization/models/currency-code.model';
import { type Timezone, timezoneEnum } from '../../../localization/models/timezone.model';
import { Recurrence } from '../../../recurrence/recurrence.model';
import { InvoiceItem } from './invoice-item.model';
import { RECURRING_INVOICE_BILLING_TIMING_VALUES, type RecurringInvoiceBillingTiming } from './recurring-invoice-billing-timing.model';
import { RecurringInvoiceOccurrence } from './recurring-invoice-occurrence.model';
import { RECURRING_INVOICE_OUTCOME_VALUES, type RecurringInvoiceOutcome } from './recurring-invoice-outcome.model';

/**
 * An invoice to a recipient that recurs: each period between two days of its recurrence is billed by an invoice of its
 * items stating the period, created once a day by the `RecurringInvoiceCronJob`. Stored by `ZibriInvoicingPlugin` when
 * your data source declares it.
 */
@Entity({ allowOrphan: true })
export class RecurringInvoice extends BaseTenantEntity() {
    /**
     * The id the application keeps the recipient by, such as of its customer.
     */
    @Property.string()
    recipientId!: string;

    /**
     * What each invoice charges for.
     */
    @Property.array({ items: { type: 'object', cls: () => InvoiceItem } })
    items!: InvoiceItem[];

    /**
     * The currency of the invoices.
     */
    @Property.string({ enum: currencyCodeEnum })
    currency!: CurrencyCode;

    /**
     * The paragraphs before the items.
     */
    @Property.array({ items: { type: 'string' } })
    textBeforeItems!: string[];

    /**
     * The paragraphs after the items.
     */
    @Property.array({ items: { type: 'string' } })
    textAfterItems!: string[];

    /**
     * The days the periods start on.
     */
    @Property.object({ cls: () => Recurrence })
    recurrence!: Recurrence;

    /**
     * The first day a period may start on.
     */
    @Property.date()
    startsOn!: Date;

    /**
     * The time zone the days are counted in.
     */
    @Property.string({ enum: timezoneEnum })
    timezone!: Timezone;

    /**
     * The days after the day of an invoice it is due.
     */
    @Property.number({ format: 'integer', min: 0, max: 366 })
    daysToPay!: number;

    /**
     * Whether a period is billed on its first day or on the day after its last.
     */
    @Property.string({ enum: RECURRING_INVOICE_BILLING_TIMING_VALUES })
    billedIn!: RecurringInvoiceBillingTiming;

    /**
     * Whether a draft is created or an invoice issued and mailed.
     */
    @Property.string({ enum: RECURRING_INVOICE_OUTCOME_VALUES })
    creates!: RecurringInvoiceOutcome;

    /**
     * When it was paused, or null while it runs.
     */
    @Property.date({ required: false })
    pausedAt?: Date | null;

    /**
     * The day it was started or last resumed on. A period billed on a day before it is not billed, so that neither
     * a start in the past nor a pause bills after the fact.
     */
    @Property.date()
    activeFrom!: Date;

    /**
     * The periods it billed.
     */
    @Property.oneToMany({ target: () => RecurringInvoiceOccurrence, inverseSide: 'recurringInvoice', required: false })
    occurrences?: RecurringInvoiceOccurrence[];
}
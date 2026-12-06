import { Property } from '../../../entity/decorators/property.decorator';
import { type CurrencyCode, currencyCodeEnum } from '../../../localization/models/currency-code.model';
import { type Timezone, timezoneEnum } from '../../../localization/models/timezone.model';
import { Recurrence } from '../../../recurrence/recurrence.model';
import { InvoiceItem } from './invoice-item.model';
import { RECURRING_INVOICE_BILLING_TIMING_VALUES, type RecurringInvoiceBillingTiming } from './recurring-invoice-billing-timing.model';
import { RECURRING_INVOICE_OUTCOME_VALUES, type RecurringInvoiceOutcome } from './recurring-invoice-outcome.model';

/**
 * A recurring invoice to a recipient, as `POST /recurring-invoices` of the `RecurringInvoicesController` takes it.
 * Each period between two days of its recurrence is billed by an invoice of its items, stating the period.
 */
export class NewRecurringInvoice {
    /**
     * The id the application keeps the recipient by, such as of its customer. Each invoice states its address as the
     * invoice recipient service resolves it then.
     */
    @Property.string()
    recipientId!: string;

    /**
     * What each invoice charges for.
     */
    @Property.array({ items: { type: 'object', cls: () => InvoiceItem } })
    items!: InvoiceItem[];

    /**
     * The currency of the invoices, such as `EUR`.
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
     * The days the periods start on. A period ends the day before the next one starts. Its `until` and `count` end
     * the periods billed.
     */
    @Property.object({ cls: () => Recurrence })
    recurrence!: Recurrence;

    /**
     * The first day a period may start on, at its midnight UTC, such as `2026-01-01`.
     */
    @Property.date()
    startsOn!: Date;

    /**
     * The time zone the days are counted in, such as `Europe/Berlin`.
     */
    @Property.string({ enum: timezoneEnum })
    timezone!: Timezone;

    /**
     * The days after the day of an invoice it is due.
     */
    @Property.number({ format: 'integer', min: 0, max: 366 })
    daysToPay!: number;

    /**
     * Whether a period is billed on its first day, `advance`, or on the day after its last, `arrears`.
     */
    @Property.string({ enum: RECURRING_INVOICE_BILLING_TIMING_VALUES })
    billedIn!: RecurringInvoiceBillingTiming;

    /**
     * Whether a `draft` is created, which a person issues, or an invoice that is `issued` and mailed at once.
     */
    @Property.string({ enum: RECURRING_INVOICE_OUTCOME_VALUES })
    creates!: RecurringInvoiceOutcome;
}
import { Property } from '../../../entity/decorators/property.decorator';
import { BigNumber } from '../../../utilities/number.utilities';
import { InvoicePaymentStatus } from '../models/invoice-payment-status.enum';
import { InvoiceType } from '../models/invoice-type.enum';

/**
 * An invoice as the MCP tools answer it: its number, days, totals and what of it is paid, and no more of its customer
 * than the name, as what a tool answers is sent to the provider of the model.
 */
export class AssistantInvoice {
    /**
     * The id of the invoice.
     */
    @Property.string({ format: 'uuid' })
    id!: string;

    /**
     * The number of the invoice.
     */
    @Property.string()
    number!: string;

    /**
     * An invoice, `INVOICE`, or a credit note, `CREDIT_NOTE`.
     */
    @Property.string({ enum: InvoiceType })
    type!: InvoiceType;

    /**
     * Whether the company issued it for what it buys: the company pays it, and is not paid.
     */
    @Property.boolean()
    selfBilled!: boolean;

    /**
     * Whether it is issued, or still a draft.
     */
    @Property.boolean()
    issued!: boolean;

    /**
     * The day of the invoice.
     */
    @Property.date()
    date!: Date;

    /**
     * The day it is due on.
     */
    @Property.date()
    dueDate!: Date;

    /**
     * The currency of the amounts, such as `EUR`.
     */
    @Property.string()
    currency!: string;

    /**
     * The name of the customer, the supplier of a self-billed invoice: the name of a company, or the first and last
     * name of a person.
     */
    @Property.string()
    customerName!: string;

    /**
     * The total before tax.
     */
    @Property.number({ format: 'bignumber' })
    totalBeforeTax!: BigNumber;

    /**
     * The total after tax.
     */
    @Property.number({ format: 'bignumber' })
    total!: BigNumber;

    /**
     * What is paid of it, null where nothing is known of payments.
     */
    @Property.number({ format: 'bignumber', required: false })
    paid!: BigNumber | null;

    /**
     * What of it is left to pay after its credit notes and payments, null where nothing is known of payments.
     */
    @Property.number({ format: 'bignumber', required: false })
    open!: BigNumber | null;

    /**
     * Whether it is open, partly paid, paid or credited, null where nothing is known of payments.
     */
    @Property.string({ enum: InvoicePaymentStatus, required: false })
    paymentStatus!: InvoicePaymentStatus | null;
}
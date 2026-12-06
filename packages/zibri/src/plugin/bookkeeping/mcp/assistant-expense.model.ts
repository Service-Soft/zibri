import { Property } from '../../../entity/decorators/property.decorator';
import { BigNumber } from '../../../utilities/number.utilities';

/**
 * An expense as the MCP tools answer it: its document, totals and account, and no more of its supplier than the name,
 * as what a tool answers is sent to the provider of the model.
 */
export class AssistantExpense {
    /**
     * The id of the expense.
     */
    @Property.string({ format: 'uuid' })
    id!: string;

    /**
     * The number of the document of the supplier, such as their invoice number.
     */
    @Property.string()
    documentNumber!: string;

    /**
     * The day of the document.
     */
    @Property.date()
    documentDate!: Date;

    /**
     * The day it is due on, if the document names one.
     */
    @Property.date({ required: false })
    dueDate!: Date | null;

    /**
     * The name of the supplier.
     */
    @Property.string()
    supplierName!: string;

    /**
     * The currency of the amounts, such as `EUR`.
     */
    @Property.string()
    currency!: string;

    /**
     * The total before tax.
     */
    @Property.number({ format: 'bignumber' })
    net!: BigNumber;

    /**
     * The tax.
     */
    @Property.number({ format: 'bignumber' })
    tax!: BigNumber;

    /**
     * The total after tax.
     */
    @Property.number({ format: 'bignumber' })
    total!: BigNumber;

    /**
     * The id of the account it is booked on.
     */
    @Property.string({ format: 'uuid' })
    accountId!: string;

    /**
     * Whether it is recorded, which posted it, or still a draft.
     */
    @Property.boolean()
    recorded!: boolean;
}
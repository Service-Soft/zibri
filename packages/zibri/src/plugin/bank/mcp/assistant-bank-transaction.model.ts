import { Property } from '../../../entity/decorators/property.decorator';
import { BigNumber } from '../../../utilities/number.utilities';

/**
 * A transaction as the MCP tools answer it: what matching it takes, and no more of the counterparty than its name and
 * the end of its IBAN, as what a tool answers is sent to the provider of the model.
 */
export class AssistantBankTransaction {
    /**
     * The id of the transaction.
     */
    @Property.string({ format: 'uuid' })
    id!: string;

    /**
     * The day it was booked on.
     */
    @Property.date()
    bookingDate!: Date;

    /**
     * The amount, above zero for money received and below zero for money paid.
     */
    @Property.number({ format: 'bignumber' })
    amount!: BigNumber;

    /**
     * The currency of the amount, such as `EUR`.
     */
    @Property.string()
    currency!: string;

    /**
     * The name of who paid or was paid, if the bank names one.
     */
    @Property.string({ required: false })
    counterpartyName!: string | null;

    /**
     * The last 4 characters of the IBAN of the counterparty, if the bank names one.
     */
    @Property.string({ required: false })
    counterpartyIbanEnding!: string | null;

    /**
     * The purpose of the payment, such as the number of the invoice it pays.
     */
    @Property.string({ required: false })
    remittanceInformation!: string | null;

    /**
     * What of the amount, without its sign, is not matched yet.
     */
    @Property.number({ format: 'bignumber' })
    openAmount!: BigNumber;
}
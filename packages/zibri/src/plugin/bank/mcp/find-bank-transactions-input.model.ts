import { Property } from '../../../entity/decorators/property.decorator';
import { BankTransactionStatus } from '../models/bank-transaction-status.enum';

/**
 * What the MCP tool `bank.transactions.find` takes.
 */
export class FindBankTransactionsInput {
    /**
     * Only the transactions with something left to match, `OPEN`, or those matched in full, `MATCHED`.
     */
    @Property.string({ enum: BankTransactionStatus, required: false })
    status?: BankTransactionStatus;

    /**
     * Only the transactions a pending suggestion proposes a match of, or only those without one.
     */
    @Property.boolean({ required: false })
    awaitingApproval?: boolean;

    /**
     * Only the transactions booked on this day or after, such as `2026-11-01`.
     */
    @Property.date({ required: false })
    from?: Date;

    /**
     * Only the transactions booked on this day or before, such as `2026-11-30`.
     */
    @Property.date({ required: false })
    until?: Date;

    /**
     * The page of the transactions, from 1. 1 by default.
     */
    @Property.number({ format: 'integer', min: 1, required: false })
    page?: number;
}
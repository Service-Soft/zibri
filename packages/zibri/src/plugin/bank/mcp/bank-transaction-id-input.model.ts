import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `bank.transactions.suggestions.find` takes.
 */
export class BankTransactionIdInput {
    /**
     * The id of the transaction.
     */
    @Property.string({ format: 'uuid' })
    transactionId!: string;
}
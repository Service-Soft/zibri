import { Property } from '../../../entity/decorators/property.decorator';
import { AssistantBankTransaction } from './assistant-bank-transaction.model';

/**
 * What the MCP tool `bank.transactions.find` answers.
 */
export class FoundBankTransactions {
    /**
     * The transactions of the page, the latest booking first.
     */
    @Property.array({ items: { type: 'object', cls: () => AssistantBankTransaction } })
    transactions!: AssistantBankTransaction[];

    /**
     * How many transactions the search finds on every page.
     */
    @Property.number({ format: 'integer' })
    total!: number;
}
import { Property } from '../../../entity/decorators/property.decorator';
import { BankTransactionSuggestion } from '../models/bank-transaction-suggestion.model';

/**
 * What the MCP tool `bank.transactions.suggestions.find` answers.
 */
export class FoundBankTransactionSuggestions {
    /**
     * The pending suggestions of the transaction, the most likely first.
     */
    @Property.array({ items: { type: 'object', cls: () => BankTransactionSuggestion } })
    suggestions!: BankTransactionSuggestion[];
}
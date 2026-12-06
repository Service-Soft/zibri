import { Property } from '../../../entity/decorators/property.decorator';
import { BookkeepingAccount } from '../models/bookkeeping-account.model';

/**
 * What the MCP tool `bookkeeping.accounts.find` answers.
 */
export class FoundBookkeepingAccounts {
    /**
     * The accounts, by number.
     */
    @Property.array({ items: { type: 'object', cls: () => BookkeepingAccount } })
    accounts!: BookkeepingAccount[];
}
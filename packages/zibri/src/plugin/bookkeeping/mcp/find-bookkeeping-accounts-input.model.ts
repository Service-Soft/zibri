import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `bookkeeping.accounts.find` takes.
 */
export class FindBookkeepingAccountsInput {
    /**
     * The start of the number of the accounts, or a part of their name.
     */
    @Property.string({ required: false })
    search?: string;

    /**
     * Only the accounts not closed, or only the closed ones.
     */
    @Property.boolean({ required: false })
    open?: boolean;
}
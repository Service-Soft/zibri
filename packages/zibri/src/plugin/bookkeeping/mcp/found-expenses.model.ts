import { Property } from '../../../entity/decorators/property.decorator';
import { AssistantExpense } from './assistant-expense.model';

/**
 * What the MCP tool `bookkeeping.expenses.find` answers.
 */
export class FoundExpenses {
    /**
     * The expenses of the page, the latest document first.
     */
    @Property.array({ items: { type: 'object', cls: () => AssistantExpense } })
    expenses!: AssistantExpense[];

    /**
     * How many expenses the search finds on every page.
     */
    @Property.number({ format: 'integer' })
    total!: number;
}
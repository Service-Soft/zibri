import { Property } from '../../../entity/decorators/property.decorator';
import { OmitClass } from '../../../entity/omit-class.model';
import { Expense } from './expense.model';

/**
 * An expense as the routes of `/bookkeeping/expenses` answer it: with the expense that corrects it, which an expense
 * doesn't store, as a recorded one isn't changed.
 */
export class ExpenseDetails extends OmitClass(Expense, []) {
    /**
     * The id of the expense that corrects this one, or null while none does. An expense is corrected once.
     */
    @Property.string({ format: 'uuid', required: false })
    correctedByExpenseId!: string | null;
}
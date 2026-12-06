import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `bookkeeping.expenses.find` takes.
 */
export class FindExpensesInput {
    /**
     * A part of the document number or of the name of the supplier of the expenses.
     */
    @Property.string({ required: false })
    search?: string;

    /**
     * The page of the expenses, from 1. 1 by default.
     */
    @Property.number({ format: 'integer', min: 1, required: false })
    page?: number;
}
import { Property } from '../../../entity/decorators/property.decorator';
import { BookkeepingStatement } from '../models/bookkeeping-statement.model';
import { BookkeepingTrialBalance } from '../models/bookkeeping-trial-balance.model';
import { FiscalYear } from '../models/fiscal-year.model';

/**
 * What the MCP tool `bookkeeping.reports.get` answers: the reports of a fiscal year.
 */
export class FiscalYearReports {
    /**
     * The fiscal year.
     */
    @Property.object({ cls: () => FiscalYear })
    fiscalYear!: FiscalYear;

    /**
     * Its trial balance, up to its last day.
     */
    @Property.object({ cls: () => BookkeepingTrialBalance })
    trialBalance!: BookkeepingTrialBalance;

    /**
     * Its balance sheet, in the form that applies to it.
     */
    @Property.object({ cls: () => BookkeepingStatement })
    balanceSheet!: BookkeepingStatement;

    /**
     * Its income statement, in the form that applies to it.
     */
    @Property.object({ cls: () => BookkeepingStatement })
    incomeStatement!: BookkeepingStatement;
}
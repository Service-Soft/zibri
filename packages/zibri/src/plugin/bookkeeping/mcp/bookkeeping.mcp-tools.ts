import { type PaginationResult } from '../../../data-source/models/pagination-result.model';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { inject } from '../../../di/inject.function';
import { type DiProvider } from '../../../di/models/di-provider.model';
import { BigNumber } from '../../../utilities/number.utilities';
import { type McpReadTool } from '../../mcp/models/mcp-read-tool.model';
import { type McpTool } from '../../mcp/models/mcp-tool.model';
import { provideMcpTool } from '../../mcp/provide-mcp-tool.function';
import { ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS } from '../bookkeeping.tokens';
import { BookkeepingRevenueReport } from '../models/bookkeeping-revenue-report.model';
import { type Expense } from '../models/expense.model';
import { FiscalYear } from '../models/fiscal-year.model';
import { JournalEntryPage } from '../models/journal-entry-page.model';
import { ZibriBookkeepingPermissions } from '../models/zibri-bookkeeping-permissions.model';
import { type BookkeepingReportServiceInterface } from '../services/bookkeeping-report-service.interface';
import { type AssistantExpense } from './assistant-expense.model';
import { FindBookkeepingAccountsInput } from './find-bookkeeping-accounts-input.model';
import { FindExpensesInput } from './find-expenses-input.model';
import { FindJournalEntriesInput } from './find-journal-entries-input.model';
import { FiscalYearReportsInput } from './fiscal-year-reports-input.model';
import { FiscalYearReports } from './fiscal-year-reports.model';
import { FoundBookkeepingAccounts } from './found-bookkeeping-accounts.model';
import { FoundExpenses } from './found-expenses.model';
import { RevenueInput } from './revenue-input.model';

// a page an assistant reads at once
const PAGE_SIZE: number = 50;

/**
 * Finds the accounts of the books of the tenant.
 */
export const findBookkeepingAccountsTool: McpReadTool<FindBookkeepingAccountsInput, FoundBookkeepingAccounts> = {
    kind: 'read',
    name: 'bookkeeping.accounts.find',
    title: 'Find accounts of the books',
    description: 'Finds the accounts of the books by the start of their number or a part of their name, open or closed, '
        + 'by number, such as the one to match a bank transaction of fees with.',
    input: FindBookkeepingAccountsInput,
    output: FoundBookkeepingAccounts,
    permission: ZibriBookkeepingPermissions.BOOKKEEPING_READ,
    async read(input: FindBookkeepingAccountsInput): Promise<FoundBookkeepingAccounts> {
        return {
            accounts: await inject(ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS.JOURNAL_SERVICE)
                .findAccounts({ search: input.search, open: input.open })
        };
    }
};

/**
 * Finds the expenses of the tenant.
 */
export const findExpensesTool: McpReadTool<FindExpensesInput, FoundExpenses> = {
    kind: 'read',
    name: 'bookkeeping.expenses.find',
    title: 'Find expenses',
    description: 'Finds the expenses, with their totals, by a part of their document number or the name of their '
        + 'supplier, such as the one a bank transaction pays. The latest document first, 50 a page.',
    input: FindExpensesInput,
    output: FoundExpenses,
    permission: ZibriBookkeepingPermissions.BOOKKEEPING_READ,
    async read(input: FindExpensesInput): Promise<FoundExpenses> {
        const found: PaginationResult<Expense> = await inject(ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS.EXPENSE_SERVICE)
            .findExpenses(input.page ?? 1, PAGE_SIZE, { search: input.search });
        return { expenses: found.items.map(expense => resolveAssistantExpense(expense)), total: found.totalAmount };
    }
};

/**
 * Finds the entries of the journal of the tenant.
 */
export const findJournalEntriesTool: McpReadTool<FindJournalEntriesInput, JournalEntryPage> = {
    kind: 'read',
    name: 'bookkeeping.entries.find',
    title: 'Find entries of the journal',
    description: 'Finds the entries of the journal with their lines, posted on the days of a range or with a line on '
        + 'an account, and the sums of the debits and credits of all found. By posting day, 50 a page.',
    input: FindJournalEntriesInput,
    output: JournalEntryPage,
    permission: ZibriBookkeepingPermissions.BOOKKEEPING_READ,
    async read(input: FindJournalEntriesInput): Promise<JournalEntryPage> {
        return await inject(ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS.JOURNAL_SERVICE).findEntries(input.page ?? 1, PAGE_SIZE, {
            fiscalYearId: undefined,
            from: input.from,
            until: input.until,
            accountId: input.accountId
        });
    }
};

/**
 * Reads the reports of a fiscal year of the tenant.
 */
export const getFiscalYearReportsTool: McpReadTool<FiscalYearReportsInput, FiscalYearReports> = {
    kind: 'read',
    name: 'bookkeeping.reports.get',
    title: 'Read the reports of a fiscal year',
    description: 'Reads the trial balance, the balance sheet and the income statement of the fiscal year holding a day, '
        + 'today by default.',
    input: FiscalYearReportsInput,
    output: FiscalYearReports,
    permission: ZibriBookkeepingPermissions.BOOKKEEPING_READ,
    async read(input: FiscalYearReportsInput): Promise<FiscalYearReports> {
        const now: Date = new Date();
        // a fiscal year runs from the midnight of its first day to the one of its last
        const day: Date = input.day ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const fiscalYear: FiscalYear = await inject<Repository<FiscalYear>>(repositoryTokenFor(FiscalYear)).findOne({
            where: { start: { beforeOrOn: day }, end: { afterOrOn: day } },
            required: true
        });
        const reports: BookkeepingReportServiceInterface = inject(ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS.REPORT_SERVICE);
        return {
            fiscalYear,
            trialBalance: await reports.resolveTrialBalance(fiscalYear.id, undefined),
            balanceSheet: await reports.resolveBalanceSheet(fiscalYear.id, undefined),
            incomeStatement: await reports.resolveIncomeStatement(fiscalYear.id, undefined)
        };
    }
};

/**
 * Reads the revenue of a calendar year of the tenant.
 */
export const getRevenueTool: McpReadTool<RevenueInput, BookkeepingRevenueReport> = {
    kind: 'read',
    name: 'bookkeeping.revenue.get',
    title: 'Read the revenue of a year',
    description: 'Reads the revenue of a calendar year, of each revenue account and in total, such as to watch the '
        + 'turnover limits of a small business.',
    input: RevenueInput,
    output: BookkeepingRevenueReport,
    permission: ZibriBookkeepingPermissions.BOOKKEEPING_READ,
    async read(input: RevenueInput): Promise<BookkeepingRevenueReport> {
        return await inject(ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS.REPORT_SERVICE).resolveRevenue(input.year);
    }
};

/**
 * The MCP tools of the bookkeeping plugin, in the order a client lists them.
 */
export const BOOKKEEPING_MCP_TOOLS: McpTool[] = [
    findBookkeepingAccountsTool,
    findExpensesTool,
    findJournalEntriesTool,
    getFiscalYearReportsTool,
    getRevenueTool
];

/**
 * Provides the MCP tools of the bookkeeping plugin, for the providers of an application with `ZibriMcpPlugin`.
 * @returns The providers.
 */
export function provideBookkeepingMcpTools(): DiProvider<unknown>[] {
    return BOOKKEEPING_MCP_TOOLS.map(tool => provideMcpTool(tool));
}

/**
 * Narrows an expense to what the tools answer of it, with its totals.
 * @param expense - The expense.
 * @returns What the tools answer.
 */
function resolveAssistantExpense(expense: Expense): AssistantExpense {
    const net: BigNumber = expense.totals.reduce((sum, total) => sum.plus(total.net), new BigNumber(0));
    const tax: BigNumber = expense.totals.reduce((sum, total) => sum.plus(total.tax), new BigNumber(0));
    return {
        id: expense.id,
        documentNumber: expense.documentNumber,
        documentDate: expense.documentDate,
        dueDate: expense.dueDate ?? null,
        supplierName: expense.supplier.name,
        currency: expense.currency,
        net,
        tax,
        total: net.plus(tax),
        accountId: expense.accountId,
        recorded: expense.recordedAt != undefined
    };
}
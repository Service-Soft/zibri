import { type PaginationResult } from '../../../data-source/models/pagination-result.model';
import { inject } from '../../../di/inject.function';
import { type DiProvider } from '../../../di/models/di-provider.model';
import { InjectionToken } from '../../../di/models/injection-token.model';
import { type ApprovalAction } from '../../approval/models/approval-action.model';
import { MCP_TOOL_DI_VARIANT } from '../../mcp/mcp.tokens';
import { type McpReadTool } from '../../mcp/models/mcp-read-tool.model';
import { type McpTool } from '../../mcp/models/mcp-tool.model';
import { type McpWriteTool } from '../../mcp/models/mcp-write-tool.model';
import { provideMcpTool } from '../../mcp/provide-mcp-tool.function';
import { ZIBRI_BANK_PLUGIN_DI_TOKENS } from '../bank.tokens';
import { type BankMatchInput } from '../models/bank-match-input.model';
import { type BankMatch } from '../models/bank-match.model';
import { type BankTransactionDetails } from '../models/bank-transaction-details.model';
import { ZibriBankPermissions } from '../models/zibri-bank-permissions.model';
import { type AssistantBankTransaction } from './assistant-bank-transaction.model';
import { BankTransactionIdInput } from './bank-transaction-id-input.model';
import { FindBankTransactionsInput } from './find-bank-transactions-input.model';
import { FoundBankTransactionSuggestions } from './found-bank-transaction-suggestions.model';
import { FoundBankTransactions } from './found-bank-transactions.model';

// a page an assistant reads at once
const PAGE_SIZE: number = 50;

/**
 * The name of the MCP tool that proposes a match.
 */
export const PROPOSE_BANK_MATCH_TOOL_NAME: string = 'bank.matches.propose';

/**
 * Finds the transactions of the bank accounts of the tenant, with what of each is left to match.
 */
export const findBankTransactionsTool: McpReadTool<FindBankTransactionsInput, FoundBankTransactions> = {
    kind: 'read',
    name: 'bank.transactions.find',
    title: 'Find bank transactions',
    description: 'Finds the transactions of the bank accounts, with what of each is not matched yet: those left to match, '
        + 'those matched in full, those a suggestion awaits a decision for, or those booked on the days of a range. '
        + 'The latest booking first, 50 a page.',
    input: FindBankTransactionsInput,
    output: FoundBankTransactions,
    permission: ZibriBankPermissions.BANK_TRANSACTIONS_READ,
    async read(input: FindBankTransactionsInput): Promise<FoundBankTransactions> {
        const found: PaginationResult<BankTransactionDetails> = await inject(ZIBRI_BANK_PLUGIN_DI_TOKENS.BANK_MATCH_SERVICE)
            .findTransactionDetails(input.page ?? 1, PAGE_SIZE, {
                status: input.status,
                awaitingApproval: input.awaitingApproval,
                from: input.from,
                until: input.until
            });
        return { transactions: found.items.map(details => resolveAssistantTransaction(details)), total: found.totalAmount };
    }
};

/**
 * Finds the pending suggestions of a transaction.
 */
export const findBankTransactionSuggestionsTool: McpReadTool<BankTransactionIdInput, FoundBankTransactionSuggestions> = {
    kind: 'read',
    name: 'bank.transactions.suggestions.find',
    title: 'Read the suggested matches of a bank transaction',
    description: 'Reads the matches suggested for a bank transaction that await a decision, the most likely first, '
        + 'each with its confidence and why it was suggested.',
    input: BankTransactionIdInput,
    output: FoundBankTransactionSuggestions,
    permission: ZibriBankPermissions.BANK_TRANSACTIONS_READ,
    async read(input: BankTransactionIdInput): Promise<FoundBankTransactionSuggestions> {
        return { suggestions: await inject(ZIBRI_BANK_PLUGIN_DI_TOKENS.BANK_MATCH_SERVICE).findSuggestions(input.transactionId) };
    }
};

/**
 * Resolves the tool that proposes a match of a transaction, of the action `bank.match` the bank plugin registers.
 * @param action - The action.
 * @returns The tool.
 */
export function resolveProposeBankMatchTool(action: ApprovalAction<BankMatchInput, BankMatch>): McpWriteTool<BankMatchInput> {
    return {
        kind: 'write',
        name: PROPOSE_BANK_MATCH_TOOL_NAME,
        title: 'Propose a match of a bank transaction',
        description: 'Proposes to match a part of a bank transaction with what it pays or is booked as: an invoice, '
            + 'which money received pays, or money paid for a self-billed one, an expense, or an account of the books, '
            + 'such as for bank fees. The amount is the part, without a sign, at most what of the transaction and of '
            + 'the target is not matched yet. It always becomes an approval request, which a person approves or rejects.',
        action
    };
}

/**
 * The MCP tools of the bank plugin that read, in the order a client lists them.
 */
export const BANK_MCP_READ_TOOLS: McpTool[] = [findBankTransactionsTool, findBankTransactionSuggestionsTool];

/**
 * Provides the MCP tools of the bank plugin, for the providers of an application with `ZibriMcpPlugin`. The one
 * proposing a match takes `ZibriApprovalPlugin`, and `matching` of the bank plugin options, without which every
 * proposal is refused.
 * @returns The providers.
 */
export function provideBankMcpTools(): DiProvider<unknown>[] {
    return [
        ...BANK_MCP_READ_TOOLS.map(tool => provideMcpTool(tool)),
        {
            token: new InjectionToken<McpTool>(`zi.mcp.tool.${PROPOSE_BANK_MATCH_TOOL_NAME}`),
            // the action the bank plugin registers, which the MCP plugin checks the tool proposes
            useFactory: () => resolveProposeBankMatchTool(inject(ZIBRI_BANK_PLUGIN_DI_TOKENS.BANK_MATCH_APPROVAL_ACTION)),
            variants: [MCP_TOOL_DI_VARIANT]
        }
    ];
}

/**
 * Narrows a transaction to what the tools answer of it.
 * @param details - The transaction, with what of it is open.
 * @returns What the tools answer.
 */
function resolveAssistantTransaction(details: BankTransactionDetails): AssistantBankTransaction {
    const transaction: BankTransactionDetails['transaction'] = details.transaction;
    return {
        id: transaction.id,
        bookingDate: transaction.bookingDate,
        amount: transaction.amount,
        currency: transaction.currency,
        counterpartyName: transaction.counterpartyName ?? null,
        counterpartyIbanEnding: transaction.counterpartyIban?.slice(-4) ?? null,
        remittanceInformation: transaction.remittanceInformation ?? null,
        openAmount: details.openAmount
    };
}
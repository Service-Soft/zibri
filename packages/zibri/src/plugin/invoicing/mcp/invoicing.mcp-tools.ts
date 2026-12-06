import { type PaginationResult } from '../../../data-source/models/pagination-result.model';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { inject } from '../../../di/inject.function';
import { type DiProvider } from '../../../di/models/di-provider.model';
import { type McpReadTool } from '../../mcp/models/mcp-read-tool.model';
import { type McpTool } from '../../mcp/models/mcp-tool.model';
import { provideMcpTool } from '../../mcp/provide-mcp-tool.function';
import { ZIBRI_INVOICING_PLUGIN_DI_TOKENS } from '../invoicing.tokens';
import { type InvoicePaymentState } from '../models/invoice-payment-state.model';
import { InvoiceType } from '../models/invoice-type.enum';
import { Invoice } from '../models/invoice.model';
import { ZibriInvoicingPermissions } from '../models/zibri-invoicing-permissions.model';
import { type InvoiceCalcServiceInterface } from '../services/invoice-calc-service.interface';
import { AssistantInvoice } from './assistant-invoice.model';
import { FindInvoicesInput } from './find-invoices-input.model';
import { FoundInvoices } from './found-invoices.model';
import { InvoiceIdInput } from './invoice-id-input.model';

// a page an assistant reads at once
const PAGE_SIZE: number = 50;

/**
 * Finds the invoices and credit notes of the tenant.
 */
export const findInvoicesTool: McpReadTool<FindInvoicesInput, FoundInvoices> = {
    kind: 'read',
    name: 'invoicing.invoices.find',
    title: 'Find invoices',
    description: 'Finds the invoices and credit notes, with their totals and what of each is paid: by a part of their '
        + 'number or the name of their customer, issued or drafts, invoices or credit notes, or with something left to '
        + 'pay or not. The latest day first, 50 a page.',
    input: FindInvoicesInput,
    output: FoundInvoices,
    permission: ZibriInvoicingPermissions.INVOICING_INVOICES_READ,
    async read(input: FindInvoicesInput): Promise<FoundInvoices> {
        const found: PaginationResult<Invoice> = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_SERVICE)
            .findInvoices(input.page ?? 1, PAGE_SIZE, { search: input.search, issued: input.issued, type: input.type, open: input.open });
        const states: InvoicePaymentState[] | undefined = await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PAYMENT_SERVICE)
            .resolvePaymentStates(found.items);
        return {
            invoices: await Promise.all(found.items.map(async (invoice, index) => await resolveAssistantInvoice(invoice, states?.[index]))),
            total: found.totalAmount
        };
    }
};

/**
 * Reads an invoice of the tenant.
 */
export const getInvoiceTool: McpReadTool<InvoiceIdInput, AssistantInvoice> = {
    kind: 'read',
    name: 'invoicing.invoices.get',
    title: 'Read an invoice',
    description: 'Reads an invoice or credit note, with its totals and what of it is paid, such as the one a suggested '
        + 'match of a bank transaction names.',
    input: InvoiceIdInput,
    output: AssistantInvoice,
    permission: ZibriInvoicingPermissions.INVOICING_INVOICES_READ,
    async read(input: InvoiceIdInput): Promise<AssistantInvoice> {
        const invoice: Invoice = await inject<Repository<Invoice>>(repositoryTokenFor(Invoice)).findById(input.invoiceId);
        return await resolveAssistantInvoice(
            invoice,
            await inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_PAYMENT_SERVICE).resolvePaymentState(invoice)
        );
    }
};

/**
 * The MCP tools of the invoicing plugin, in the order a client lists them.
 */
export const INVOICING_MCP_TOOLS: McpTool[] = [findInvoicesTool, getInvoiceTool];

/**
 * Provides the MCP tools of the invoicing plugin, for the providers of an application with `ZibriMcpPlugin`.
 * @returns The providers.
 */
export function provideInvoicingMcpTools(): DiProvider<unknown>[] {
    return INVOICING_MCP_TOOLS.map(tool => provideMcpTool(tool));
}

/**
 * Narrows an invoice to what the tools answer of it, with its totals and what of it is paid.
 * @param invoice - The invoice.
 * @param state - What of it is paid, undefined where nothing is known of payments.
 * @returns What the tools answer.
 */
async function resolveAssistantInvoice(invoice: Invoice, state: InvoicePaymentState | undefined): Promise<AssistantInvoice> {
    // eslint-disable-next-line typescript/no-unsafe-assignment
    const calc: InvoiceCalcServiceInterface<Invoice> = inject(ZIBRI_INVOICING_PLUGIN_DI_TOKENS.INVOICE_CALC_SERVICE);
    const address: Invoice['customerAddressData'] = invoice.customerAddressData;
    return {
        id: invoice.id,
        number: invoice.number,
        type: invoice.type ?? InvoiceType.INVOICE,
        selfBilled: invoice.selfBilled === true,
        issued: invoice.issuedAt != undefined,
        date: invoice.date,
        dueDate: invoice.dueDate,
        currency: invoice.currency,
        customerName: address.company ? address.companyName ?? '' : `${address.firstName} ${address.lastName}`.trim(),
        totalBeforeTax: await calc.getTotalBeforeTax(invoice),
        total: await calc.getTotalAfterTax(invoice),
        paid: state?.paid ?? null,
        open: state?.open ?? null,
        paymentStatus: state?.status ?? null
    };
}
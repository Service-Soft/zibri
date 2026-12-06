import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { addTestMember, type TestMember } from '../../../__testing__/add-test-member.function';
import { callMcp, type McpTestAnswer } from '../../../__testing__/call-mcp.function';
import { TestTimeouts } from '../../../__testing__/constants';
import { JwtUser } from '../../../__testing__/mocks/entities/jwt-user.entity';
import { Roles } from '../../../__testing__/mocks/entities/roles.enum';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders, rolesAndPermissionsProviders, type TestServerRole } from '../../../__testing__/test-server/providers';
import { type StartedTestServer, startTestServer } from '../../../__testing__/test-server/start-test-server.function';
import { type Permission } from '../../../auth/roles/permission.type';
import { ApiKeyAuthStrategy } from '../../../auth/strategies/api-key/api-key.auth-strategy';
import { ApiKey } from '../../../auth/strategies/api-key/api-key.model';
import { JwtAuthStrategy } from '../../../auth/strategies/jwt/jwt.auth-strategy';
import { type UserServiceInterface } from '../../../auth/user/user-service.interface';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { defineProvider } from '../../../di/models/di-provider.model';
import { RateLimitStoreFailurePolicy } from '../../../rate-limiting/limiter/rate-limiter-config.model';
import { Controller } from '../../../routing/decorators/controller.decorator';
import { type OmitStrict } from '../../../types/omit-strict.type';
import { BigNumber } from '../../../utilities/number.utilities';
import { UUIDUtilities } from '../../../utilities/uuid.utilities';
import { ApprovalRequestController } from '../../approval/approval-request.controller';
import { ZibriApprovalPlugin } from '../../approval/approval.plugin';
import { ApprovalRequestStatus } from '../../approval/models/approval-request-status.enum';
import { ZibriApprovalPermissions } from '../../approval/models/zibri-approval-permissions.model';
import { ZibriInvoicingPlugin } from '../../invoicing/invoicing.plugin';
import { Invoice } from '../../invoicing/models/invoice.model';
import { McpController } from '../../mcp/mcp.controller';
import { ZibriMcpPlugin } from '../../mcp/mcp.plugin';
import { BankTransactionsStatementFileStore, bankTransactionsTestEntities, bankTransactionsTestProviders } from '../bank-transactions.cases';
import { ZibriBankPlugin } from '../bank.plugin';
import { ZIBRI_BANK_PLUGIN_DI_TOKENS } from '../bank.tokens';
import { BankAccount } from '../models/bank-account.model';
import { BankTransaction } from '../models/bank-transaction.model';
import { ZibriBankPermissions } from '../models/zibri-bank-permissions.model';
import { provideBankMcpTools } from './bank.mcp-tools';

@Controller('/mcp', { versions: 'all', allowOrphan: true })
class AppMcpController extends McpController {}

@Controller('/approval-requests', { versions: 'all', allowOrphan: true })
class AppApprovalRequestController extends ApprovalRequestController {}

const MANAGER_ROLE: string = 'manager';

const ASSISTANT_ROLE: string = 'assistant';

const PERMISSIONS: Permission[] = [...Object.values(ZibriBankPermissions), ...Object.values(ZibriApprovalPermissions)];

const roles: TestServerRole[] = [
    { name: Roles.USER, level: 'platform', permissions: [], description: undefined },
    // who approves the matches the assistant proposes
    { name: MANAGER_ROLE, level: 'tenant', permissions: PERMISSIONS, description: undefined },
    // reads the transactions and proposes matches, and confirms none
    {
        name: ASSISTANT_ROLE,
        level: 'tenant',
        permissions: [ZibriBankPermissions.BANK_TRANSACTIONS_READ, ZibriBankPermissions.BANK_MATCHES_SUGGEST],
        description: undefined
    }
];

const siemens: Invoice['customerAddressData'] = {
    formOfAddress: '',
    firstName: '',
    lastName: '',
    street: 'Great Street',
    number: '42',
    postcode: '12345',
    city: 'Great City',
    company: true,
    companyName: 'Siemens AG',
    countryId: 'DE'
};

type Caller = TestMember;

let server: StartedTestServer | undefined;
let baseUrl: string = '';
const tenantId: string = UUIDUtilities.generate();
let manager: Caller;
let assistant: Caller;
let account: BankAccount;

beforeAll(async () => {
    server = await startTestServer({
        fileStores: [BankTransactionsStatementFileStore],
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, ApiKey, ...bankTransactionsTestEntities],
                repositories: defaultTestServerRepositories
            })
        ],
        authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy],
        controllers: [AppMcpController, AppApprovalRequestController],
        plugins: [
            new ZibriBankPlugin(),
            new ZibriApprovalPlugin(),
            new ZibriInvoicingPlugin(),
            new ZibriMcpPlugin({
                allowedOrigins: [],
                rateLimit: { maxRequests: 1000, windowInMs: 60_000, onStoreFailure: RateLimitStoreFailurePolicy.REJECT },
                instructions: undefined
            })
        ],
        providers: [
            ...defaultTestServerProviders,
            ...rolesAndPermissionsProviders({ permissions: PERMISSIONS, platformPermissions: [] }, roles),
            ...bankTransactionsTestProviders.filter(provider => provider.token !== ZIBRI_BANK_PLUGIN_DI_TOKENS.OPTIONS_INPUT),
            // a policy approving the sure suggestions of the system, which approves none the assistant proposes
            defineProvider({
                token: ZIBRI_BANK_PLUGIN_DI_TOKENS.OPTIONS_INPUT,
                useValue: { matching: { autoApproveConfidence: 0.9, paymentDifferenceTolerance: 0 } }
            }),
            ...provideBankMcpTools()
        ]
    });
    baseUrl = await server.start();
    const people: Repository<JwtUser> = inject(repositoryTokenFor(JwtUser));
    manager = await addTestMember(await people.create({ email: 'ada@example.com', roles: [Roles.USER] }), tenantId, MANAGER_ROLE);
    const userService: UserServiceInterface = inject(ZIBRI_DI_TOKENS.USER_SERVICE);
    if (userService.createServiceAccount == undefined) {
        throw new Error('The user service of the test server creates service accounts.');
    }
    assistant = await addTestMember(await userService.createServiceAccount(JwtUser, { name: 'assistant', roles: [Roles.USER] }, undefined), tenantId, ASSISTANT_ROLE);
    account = await inTenant(async () => await inject<Repository<BankAccount, OmitStrict<BankAccount, 'id' | 'tenantId'>>>(
        repositoryTokenFor(BankAccount)
    ).create({ iban: 'DE89370400440532013000', name: 'Business account', currency: 'EUR' }));
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

async function inTenant<T>(work: () => Promise<T>): Promise<T> {
    return await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(tenantId, work);
}

async function callTool(name: string, args: object): Promise<McpTestAnswer> {
    return await callMcp(baseUrl, assistant.headers, 'tools/call', { name, arguments: args });
}

/**
 * Issues an invoice of 1,190.00 EUR to Siemens AG.
 * @param number - Its number.
 * @returns The invoice.
 */
async function issueInvoice(number: string): Promise<Invoice> {
    return await inTenant(async () => await inject<Repository<Invoice, OmitStrict<Invoice, 'id' | 'tenantId'>>>(repositoryTokenFor(Invoice)).create({
        number,
        currency: 'EUR',
        items: [{ name: 'Consulting', amount: 1, amountUnit: { code: 'HUR', displayName: 'Hours' }, vat: { categoryCode: 'S', rate: 19 }, price: 1000 }],
        date: new Date('2026-03-01T12:00:00.000Z'),
        performanceDate: new Date('2026-03-01T12:00:00.000Z'),
        dueDate: new Date('2026-03-15T12:00:00.000Z'),
        customerAddressData: siemens,
        textBeforeItems: [],
        textAfterItems: [],
        issuedAt: new Date()
    }));
}

/**
 * Books 1,190.00 EUR received from Siemens AG.
 * @param bookingDate - The day it is booked on.
 * @param remittanceInformation - The purpose of the payment.
 * @returns The transaction.
 */
async function receivePayment(bookingDate: string, remittanceInformation: string): Promise<BankTransaction> {
    return await inTenant(async () => await inject<Repository<BankTransaction, OmitStrict<BankTransaction, 'id' | 'tenantId'>>>(
        repositoryTokenFor(BankTransaction)
    ).create({
        accountId: account.id,
        statementId: UUIDUtilities.generate(),
        bookingDate: new Date(bookingDate),
        valueDate: null,
        amount: new BigNumber('1190'),
        currency: 'EUR',
        counterpartyName: 'SIEMENS AG',
        counterpartyIban: 'DE12500105170648489890',
        remittanceInformation,
        endToEndId: 'E2E-4711',
        mandateId: null,
        creditorId: null,
        bankReference: 'REF-0815',
        deduplicationKey: UUIDUtilities.generate()
    }));
}

describe('the MCP tools of the bank plugin', () => {
    it('list the tools of the bank to the assistant', async () => {
        const listed: McpTestAnswer = await callMcp(baseUrl, assistant.headers, 'tools/list');

        expect(listed.tools?.map(tool => tool.name)).toEqual(['bank.transactions.find', 'bank.transactions.suggestions.find', 'bank.matches.propose']);
    });

    it('find the transactions, with no more of the counterparty than its name and the end of its IBAN', async () => {
        const transaction: BankTransaction = await receivePayment('2026-03-20T09:30:00.000Z', 'Invoice 2026-SIEMEN-0001');

        const found: McpTestAnswer = await callTool('bank.transactions.find', { status: 'OPEN', from: '2026-03-20', until: '2026-03-20' });

        expect(found.structuredContent).toEqual({
            transactions: [
                {
                    id: transaction.id,
                    bookingDate: '2026-03-20T09:30:00.000Z',
                    amount: '1190',
                    currency: 'EUR',
                    counterpartyName: 'SIEMENS AG',
                    counterpartyIbanEnding: '9890',
                    remittanceInformation: 'Invoice 2026-SIEMEN-0001',
                    openAmount: '1190'
                }
            ],
            total: 1
        });
    });

    it('read the suggestions of a transaction', async () => {
        // a purpose naming no invoice, which leaves the suggestion below the confidence the policy approves from
        const invoice: Invoice = await issueInvoice('2026-SIEMEN-0002');
        const transaction: BankTransaction = await receivePayment('2026-03-21T09:30:00.000Z', 'Consulting in March');
        await inTenant(async () => await inject(ZIBRI_BANK_PLUGIN_DI_TOKENS.BANK_MATCH_SERVICE).suggestMatches([transaction.id]));

        const awaiting: McpTestAnswer = await callTool('bank.transactions.find', { awaitingApproval: true, from: '2026-03-21', until: '2026-03-21' });
        const suggested: McpTestAnswer = await callTool('bank.transactions.suggestions.find', { transactionId: transaction.id });

        expect(awaiting.structuredContent?.['total']).toBe(1);
        expect(suggested.structuredContent?.['suggestions']).toEqual([expect.objectContaining({ targetType: 'INVOICE', targetId: invoice.id, amount: '1190' })]);
    });

    it('propose a match, which waits for a person whatever its confidence, and is recorded once approved', async () => {
        const invoice: Invoice = await issueInvoice('2026-SIEMEN-0003');
        const transaction: BankTransaction = await receivePayment('2026-03-22T09:30:00.000Z', 'Thanks for the consulting');

        const proposed: McpTestAnswer = await callTool('bank.matches.propose', {
            transactionId: transaction.id,
            targetType: 'INVOICE',
            targetId: invoice.id,
            amount: '1190',
            confidence: 1
        });
        expect(proposed.structuredContent?.status).toBe(ApprovalRequestStatus.PENDING);
        const approved: Response = await fetch(`${baseUrl}/approval-requests/${proposed.structuredContent?.approvalRequestId}/approve`, {
            method: 'POST',
            headers: { ...manager.headers, 'content-type': 'application/json' },
            body: '{}'
        });
        const matched: McpTestAnswer = await callTool('bank.transactions.find', { status: 'MATCHED', from: '2026-03-22', until: '2026-03-22' });

        expect(approved.status).toBe(200);
        expect(matched.structuredContent?.['transactions']).toEqual([expect.objectContaining({ id: transaction.id, openAmount: '0' })]);
    });
});
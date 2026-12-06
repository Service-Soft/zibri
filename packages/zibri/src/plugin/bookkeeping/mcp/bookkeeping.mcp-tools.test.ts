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
import { ApiKeyAuthStrategy } from '../../../auth/strategies/api-key/api-key.auth-strategy';
import { ApiKey } from '../../../auth/strategies/api-key/api-key.model';
import { JwtAuthStrategy } from '../../../auth/strategies/jwt/jwt.auth-strategy';
import { type UserServiceInterface } from '../../../auth/user/user-service.interface';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { RateLimitStoreFailurePolicy } from '../../../rate-limiting/limiter/rate-limiter-config.model';
import { Controller } from '../../../routing/decorators/controller.decorator';
import { FsUtilities } from '../../../utilities/fs.utilities';
import { ZibriApprovalPlugin } from '../../approval/approval.plugin';
import { ZibriBankPlugin } from '../../bank/bank.plugin';
import { ZibriInvoicingPlugin } from '../../invoicing/invoicing.plugin';
import { McpController } from '../../mcp/mcp.controller';
import { ZibriMcpPlugin } from '../../mcp/mcp.plugin';
import { type PostingBooks, postingTestEntities, postingTestFileStores, statementsFolder } from '../bookkeeping-postings.cases';
import { createSeededBooks, reportTestProviders } from '../bookkeeping-reports.cases';
import { receiptsFolder } from '../bookkeeping.cases';
import { ZibriBookkeepingPlugin } from '../bookkeeping.plugin';
import { ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS } from '../bookkeeping.tokens';
import { ZibriBookkeepingPermissions } from '../models/zibri-bookkeeping-permissions.model';
import { provideBookkeepingMcpTools } from './bookkeeping.mcp-tools';

@Controller('/mcp', { versions: 'all', allowOrphan: true })
class AppMcpController extends McpController {}

const ASSISTANT_ROLE: string = 'assistant';

const roles: TestServerRole[] = [
    { name: Roles.USER, level: 'platform', permissions: [], description: undefined },
    { name: ASSISTANT_ROLE, level: 'tenant', permissions: [ZibriBookkeepingPermissions.BOOKKEEPING_READ], description: undefined }
];

let server: StartedTestServer | undefined;
let baseUrl: string = '';
let books: PostingBooks;
let assistant: TestMember;

beforeAll(async () => {
    server = await startTestServer({
        fileStores: postingTestFileStores,
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, ApiKey, ...postingTestEntities],
                repositories: defaultTestServerRepositories
            })
        ],
        authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy],
        controllers: [AppMcpController],
        plugins: [
            new ZibriBookkeepingPlugin(),
            new ZibriInvoicingPlugin(),
            new ZibriApprovalPlugin(),
            new ZibriBankPlugin(),
            new ZibriMcpPlugin({
                allowedOrigins: [],
                rateLimit: { maxRequests: 1000, windowInMs: 60_000, onStoreFailure: RateLimitStoreFailurePolicy.REJECT },
                instructions: undefined
            })
        ],
        providers: [
            ...defaultTestServerProviders,
            ...rolesAndPermissionsProviders({ permissions: Object.values(ZibriBookkeepingPermissions), platformPermissions: [] }, roles),
            ...reportTestProviders,
            ...provideBookkeepingMcpTools()
        ]
    });
    baseUrl = await server.start();
    books = await createSeededBooks();
    // the size class of the corporation the statements are in the form of
    await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        books.tenantId,
        async () => await inject(ZIBRI_BOOKKEEPING_PLUGIN_DI_TOKENS.JOURNAL_SERVICE).updateFiscalYear(books.fiscalYear.id, { averageEmployees: 2 })
    );
    const userService: UserServiceInterface = inject(ZIBRI_DI_TOKENS.USER_SERVICE);
    if (userService.createServiceAccount == undefined) {
        throw new Error('The user service of the test server creates service accounts.');
    }
    assistant = await addTestMember(
        await userService.createServiceAccount(JwtUser, { name: 'assistant', roles: [Roles.USER] }, undefined),
        books.tenantId,
        ASSISTANT_ROLE
    );
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
    await FsUtilities.rm(receiptsFolder);
    await FsUtilities.rm(statementsFolder);
}, TestTimeouts.inMemory.shutdown);

async function callTool(name: string, args: object): Promise<McpTestAnswer> {
    return await callMcp(baseUrl, assistant.headers, 'tools/call', { name, arguments: args });
}

// the books of 2026 of createSeededBooks, whose reports the cases of the reports calculated by hand
describe('the MCP tools of the bookkeeping plugin', () => {
    it('list the tools of the books to the assistant', async () => {
        const listed: McpTestAnswer = await callMcp(baseUrl, assistant.headers, 'tools/list');

        expect(listed.tools?.map(tool => tool.name)).toEqual([
            'bookkeeping.accounts.find',
            'bookkeeping.expenses.find',
            'bookkeeping.entries.find',
            'bookkeeping.reports.get',
            'bookkeeping.revenue.get'
        ]);
    });

    it('find the accounts and the entries on one', async () => {
        const found: McpTestAnswer = await callTool('bookkeeping.accounts.find', { search: '42' });
        const entries: McpTestAnswer = await callTool('bookkeeping.entries.find', {
            accountId: books.accounts.rent.id,
            from: '2026-05-01',
            until: '2026-05-31'
        });

        expect(found.structuredContent?.['accounts']).toEqual([expect.objectContaining({ id: books.accounts.rent.id, number: '4210', name: 'Rent' })]);
        // the rent booked wrong, its reversal, and the rent booked again
        expect(entries.structuredContent).toEqual(expect.objectContaining({ totalAmount: 3, debit: '550', credit: '300' }));
    });

    it('find the expenses, with no more of the supplier than the name', async () => {
        const found: McpTestAnswer = await callTool('bookkeeping.expenses.find', { search: 'R-77' });

        expect(found.structuredContent).toEqual({
            expenses: [
                {
                    id: expect.any(String),
                    documentNumber: 'R-77',
                    documentDate: '2026-03-05T00:00:00.000Z',
                    dueDate: '2026-03-19T00:00:00.000Z',
                    supplierName: 'Office Supplies GmbH',
                    currency: 'EUR',
                    net: '100',
                    tax: '19',
                    total: '119',
                    accountId: books.accounts.rent.id,
                    recorded: true
                }
            ],
            total: 1
        });
    });

    it('read the reports of the fiscal year holding a day, and the revenue of a year', async () => {
        const reports: McpTestAnswer = await callTool('bookkeeping.reports.get', { day: '2026-06-30' });
        const revenue: McpTestAnswer = await callTool('bookkeeping.revenue.get', { year: 2026 });

        expect(reports.structuredContent).toEqual(expect.objectContaining({
            fiscalYear: expect.objectContaining({ id: books.fiscalYear.id }),
            trialBalance: expect.objectContaining({ fiscalYearId: books.fiscalYear.id }),
            balanceSheet: expect.objectContaining({ type: 'BALANCE_SHEET' }),
            incomeStatement: expect.objectContaining({ type: 'INCOME_STATEMENT' })
        }));
        // the two invoices of 1,000.00 and 500.00, less the credit note of 200.00
        expect(revenue.structuredContent).toEqual(expect.objectContaining({ year: 2026, total: '1300' }));
    });
});
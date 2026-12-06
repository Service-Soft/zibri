import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { addTestMember, type TestMember } from '../../../__testing__/add-test-member.function';
import { callMcp, type McpTestAnswer } from '../../../__testing__/call-mcp.function';
import { TestTimeouts } from '../../../__testing__/constants';
import { JwtUser } from '../../../__testing__/mocks/entities/jwt-user.entity';
import { Roles } from '../../../__testing__/mocks/entities/roles.enum';
import { TestInvitation } from '../../../__testing__/mocks/entities/test-invitation.entity';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders, rolesAndPermissionsProviders, TestServerRole } from '../../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../../__testing__/test-server/start-test-server.function';
import { type Permission } from '../../../auth/roles/permission.type';
import { ApiKeyAuthStrategy } from '../../../auth/strategies/api-key/api-key.auth-strategy';
import { JwtAuthStrategy } from '../../../auth/strategies/jwt/jwt.auth-strategy';
import { type UserServiceInterface } from '../../../auth/user/user-service.interface';
import { Repository } from '../../../data-source/repository/repository';
import { type Transaction } from '../../../data-source/transaction/transaction.model';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { defineProvider } from '../../../di/models/di-provider.model';
import { RateLimitStoreFailurePolicy } from '../../../rate-limiting/limiter/rate-limiter-config.model';
import { Controller } from '../../../routing/decorators/controller.decorator';
import { UUIDUtilities } from '../../../utilities/uuid.utilities';
import { ApprovalRequestController } from '../../approval/approval-request.controller';
import { ZibriApprovalPlugin } from '../../approval/approval.plugin';
import { ApprovalDecision } from '../../approval/models/approval-decision.model';
import { ApprovalRequestStatus } from '../../approval/models/approval-request-status.enum';
import { ApprovalRequest } from '../../approval/models/approval-request.model';
import { ZibriApprovalPermissions } from '../../approval/models/zibri-approval-permissions.model';
import { McpController } from '../../mcp/mcp.controller';
import { ZibriMcpPlugin } from '../../mcp/mcp.plugin';
import { TaskComment } from '../models/task-comment.model';
import { Task } from '../models/task.model';
import { Permissions, PlatformPermissions, projectsOptions, projectsTestEntities, projectsTestRoles, TenantRoles, TestProjectsController } from '../projects.cases';
import { ZibriProjectsPlugin } from '../projects.plugin';
import { ZIBRI_PROJECTS_PLUGIN_DI_TOKENS } from '../projects.tokens';
import { provideProjectsMcpTools } from './projects.mcp-tools';

@Controller('/mcp', { versions: 'all', allowOrphan: true })
class AppMcpController extends McpController {}

@Controller('/approval-requests', { versions: 'all', allowOrphan: true })
class AppApprovalRequestController extends ApprovalRequestController {}

const ASSISTANT_ROLE: string = 'assistant';

const APPROVAL_PERMISSIONS: Permission[] = Object.values(ZibriApprovalPermissions);

const roles: TestServerRole[] = [
    ...projectsTestRoles.map(role => role.name === TenantRoles.MANAGER
        // who approves the requests of the assistant
        ? { ...role, permissions: [...role.permissions, ...APPROVAL_PERMISSIONS] }
        : role),
    // reads every project and proposes, and writes nothing itself
    { name: ASSISTANT_ROLE, level: 'tenant', permissions: [Permissions.PROJECTS_READ, Permissions.PROJECTS_PROPOSE], description: undefined }
];

type Caller = TestMember;

type ToolAnswer = McpTestAnswer;

type Row = {
    id: string
};

let server: StartedTestServer | undefined;
let baseUrl: string = '';
const tenantId: string = UUIDUtilities.generate();
let manager: Caller;
let assistant: Caller;

beforeAll(async () => {
    server = await startTestServer({
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, ...projectsTestEntities.filter(entity => entity !== TestInvitation), ApprovalRequest, ApprovalDecision],
                repositories: defaultTestServerRepositories
            })
        ],
        authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy],
        controllers: [TestProjectsController, AppMcpController, AppApprovalRequestController],
        plugins: [
            new ZibriProjectsPlugin(),
            new ZibriApprovalPlugin(),
            new ZibriMcpPlugin({
                allowedOrigins: [],
                rateLimit: { maxRequests: 1000, windowInMs: 60_000, onStoreFailure: RateLimitStoreFailurePolicy.REJECT },
                instructions: undefined
            })
        ],
        providers: [
            ...defaultTestServerProviders,
            ...rolesAndPermissionsProviders(
                { permissions: [...Object.values(Permissions), ...APPROVAL_PERMISSIONS], platformPermissions: Object.values(PlatformPermissions) },
                roles
            ),
            defineProvider({ token: ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.OPTIONS_INPUT, useValue: projectsOptions }),
            ...provideProjectsMcpTools()
        ]
    });
    baseUrl = await server.start();
    const people: Repository<JwtUser> = inject(repositoryTokenFor(JwtUser));
    manager = await addTestMember(await people.create({ email: 'ada@example.com', roles: [Roles.USER] }), tenantId, TenantRoles.MANAGER);
    const userService: UserServiceInterface = inject(ZIBRI_DI_TOKENS.USER_SERVICE);
    if (userService.createServiceAccount == undefined) {
        throw new Error('The user service of the test server creates service accounts.');
    }
    assistant = await addTestMember(await userService.createServiceAccount(JwtUser, { name: 'assistant', roles: [Roles.USER] }, undefined), tenantId, ASSISTANT_ROLE);
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
}, TestTimeouts.inMemory.shutdown);

/**
 * Calls a route as somebody.
 * @param caller - Who calls it.
 * @param method - The http method.
 * @param path - The path.
 * @param body - What it is sent, if anything.
 * @returns The status and what it answered.
 */
async function call<T>(caller: Caller, method: string, path: string, body?: object): Promise<{ status: number, body: T }> {
    const res: Response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { ...caller.headers, ...body == undefined ? {} : { 'content-type': 'application/json' } },
        body: body == undefined ? undefined : JSON.stringify(body)
    });
    const text: string = await res.text();
    return { status: res.status, body: (text === '' ? undefined : JSON.parse(text)) as T };
}

/**
 * Sends the assistant's request of a method to the MCP server.
 * @param method - The method.
 * @param params - Its params.
 * @returns The result.
 */
async function mcp(method: string, params: Record<string, unknown> = {}): Promise<ToolAnswer> {
    return await callMcp(baseUrl, assistant.headers, method, params);
}

async function callTool(name: string, args: object): Promise<ToolAnswer> {
    return await mcp('tools/call', { name, arguments: args });
}

/**
 * Creates a project with a column of open tasks and one of done tasks, as the manager.
 * @param name - The name of the project.
 * @returns The ids of the project and its columns.
 */
async function createProject(name: string): Promise<{ projectId: string, todo: string, done: string }> {
    const project: Row = (await call<Row>(manager, 'POST', '/projects', { name, parentId: null })).body;
    const todo: Row = (await call<Row>(manager, 'POST', `/projects/${project.id}/columns`, { name: 'To do', isDone: false })).body;
    const done: Row = (await call<Row>(manager, 'POST', `/projects/${project.id}/columns`, { name: 'Done', isDone: true })).body;
    return { projectId: project.id, todo: todo.id, done: done.id };
}

async function createTask(projectId: string, columnId: string, title: string, extra: object = {}): Promise<Task> {
    const res: { status: number, body: Task } = await call<Task>(manager, 'POST', `/projects/${projectId}/tasks`, { columnId, title, ...extra });
    expect(res.status).toBe(200);
    return res.body;
}

async function share(projectId: string, role: string): Promise<void> {
    expect((await call(manager, 'PUT', `/projects/${projectId}/shares/${assistant.userId}`, { role })).status).toBe(200);
}

async function findTask(taskId: string): Promise<Task> {
    return await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        tenantId,
        async () => await inject<Repository<Task>>(repositoryTokenFor(Task)).findById(taskId, { unscoped: true })
    );
}

async function findTitles(projectId: string): Promise<string[]> {
    return await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(tenantId, async () => {
        const tasks: Task[] = await inject<Repository<Task>>(repositoryTokenFor(Task)).findAll({ where: { projectId }, limit: 'all', unscoped: true });
        return tasks.map(task => task.title).sort();
    });
}

describe('the MCP tools of the projects plugin', () => {
    it('are listed to an assistant that reads the projects and proposes changes', async () => {
        const listed: ToolAnswer = await mcp('tools/list');

        expect(listed.tools?.map(tool => tool.name)).toEqual(['projects.projects.find', 'projects.tasks.find', 'projects.tasks.get', 'projects.tasks.create', 'projects.tasks.update', 'projects.tasks.move', 'projects.tasks.comment']);
    });

    it('find the projects and tasks, the ones due first first, and read a task with its comments', async () => {
        const { projectId, todo } = await createProject('Website of the bakery');
        const later: Task = await createTask(projectId, todo, 'Write the texts', { dueOn: '2027-05-10', assigneeIds: [assistant.userId] });
        const sooner: Task = await createTask(projectId, todo, 'Order the domain', { dueOn: '2027-05-01' });
        await createTask(projectId, todo, 'Choose the colors', { dueOn: '2027-06-01' });
        expect((await call(manager, 'POST', `/projects/tasks/${later.id}/comments`, { text: 'The baker sends photos.' })).status).toBe(200);

        const projects: ToolAnswer = await callTool('projects.projects.find', { search: 'bakery' });
        const due: ToolAnswer = await callTool('projects.tasks.find', { projectId, dueOnOrBefore: '2027-05-31' });
        const mine: ToolAnswer = await callTool('projects.tasks.find', { projectId, assignedToMe: true });
        const read: ToolAnswer = await callTool('projects.tasks.get', { taskId: later.id });

        expect(projects.structuredContent).toMatchObject({ projects: [{ id: projectId, name: 'Website of the bakery' }], total: 1 });
        expect(due.structuredContent?.['tasks']).toMatchObject([{ id: sooner.id }, { id: later.id }]);
        expect(mine.structuredContent?.['tasks']).toMatchObject([{ id: later.id }]);
        expect(read.structuredContent).toMatchObject({ task: { id: later.id, title: 'Write the texts' }, comments: [{ text: 'The baker sends photos.' }] });
    });

    it('propose a task in a project nobody gave the assistant, which waits for a person and is created once approved', async () => {
        const { projectId, todo } = await createProject('Internal');

        const proposed: ToolAnswer = await callTool('projects.tasks.create', { projectId, columnId: todo, title: 'Renew the certificate' });

        expect(proposed.structuredContent?.status).toBe(ApprovalRequestStatus.PENDING);
        expect(await findTitles(projectId)).toEqual([]);
        const approved: { status: number } = await call(manager, 'POST', `/approval-requests/${proposed.structuredContent?.approvalRequestId}/approve`, {});
        expect(approved.status).toBe(200);
        expect(await findTitles(projectId)).toEqual(['Renew the certificate']);
    });

    it('write at once in a project shared with the assistant as editor: creating, changing and moving a task to done', async () => {
        const { projectId, todo, done } = await createProject('Shop of the club');
        await share(projectId, 'editor');

        const created: ToolAnswer = await callTool('projects.tasks.create', { projectId, columnId: todo, title: 'List the shirts' });
        expect(created.structuredContent?.status).toBe(ApprovalRequestStatus.APPROVED);
        const [task] = await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(tenantId, async () => await inject<Repository<Task>>(repositoryTokenFor(Task))
            .findAll({ where: { projectId }, limit: 'all', unscoped: true }));
        if (task == undefined) {
            throw new Error('The task was not created.');
        }
        const changed: ToolAnswer = await callTool('projects.tasks.update', { taskId: task.id, title: 'List the shirts and caps', dueOn: '2027-04-01' });
        const moved: ToolAnswer = await callTool('projects.tasks.move', { taskId: task.id, columnId: done });

        expect([changed.structuredContent?.status, moved.structuredContent?.status]).toEqual([ApprovalRequestStatus.APPROVED, ApprovalRequestStatus.APPROVED]);
        expect(await findTask(task.id)).toMatchObject({ title: 'List the shirts and caps', columnId: done, doneAt: expect.any(Date) });
    });

    it('comment at once in a project shared with the assistant as commenter, as the assistant, and propose changing a task there', async () => {
        const { projectId, todo } = await createProject('Newsletter');
        await share(projectId, 'commenter');
        const task: Task = await createTask(projectId, todo, 'Write the first issue');

        const commented: ToolAnswer = await callTool('projects.tasks.comment', { taskId: task.id, text: 'A draft is in the shared folder.' });
        const changed: ToolAnswer = await callTool('projects.tasks.update', { taskId: task.id, title: 'Write the second issue' });

        expect([commented.structuredContent?.status, changed.structuredContent?.status]).toEqual([ApprovalRequestStatus.APPROVED, ApprovalRequestStatus.PENDING]);
        const comments: TaskComment[] = await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(tenantId, async () => await inject<Repository<TaskComment>>(repositoryTokenFor(TaskComment))
            .findAll({ where: { taskId: task.id }, limit: 'all', unscoped: true }));
        expect(comments.map(comment => ({ authorId: comment.authorId, text: comment.text }))).toEqual([{ authorId: assistant.userId, text: 'A draft is in the shared folder.' }]);
        expect((await findTask(task.id)).title).toBe('Write the first issue');
    });

    it('write at once on a task assigned to the assistant alone, and propose on the other tasks of its project', async () => {
        const { projectId, todo } = await createProject('Accounting');
        const assigned: Task = await createTask(projectId, todo, 'Collect the receipts', { assigneeIds: [assistant.userId] });
        const other: Task = await createTask(projectId, todo, 'Send them to the tax advisor');

        const onAssigned: ToolAnswer = await callTool('projects.tasks.update', { taskId: assigned.id, description: 'From the shared folder.' });
        const onOther: ToolAnswer = await callTool('projects.tasks.update', { taskId: other.id, description: 'By mail.' });
        const created: ToolAnswer = await callTool('projects.tasks.create', { projectId, columnId: todo, title: 'Ask for the missing receipts' });

        expect([onAssigned.structuredContent?.status, onOther.structuredContent?.status, created.structuredContent?.status])
            .toEqual([ApprovalRequestStatus.APPROVED, ApprovalRequestStatus.PENDING, ApprovalRequestStatus.PENDING]);
        expect((await findTask(assigned.id)).description).toBe('From the shared folder.');
        expect((await findTask(other.id)).description).toBeNull();
    });

    it('write an approved task in the transaction of its approval, so that one rolled back leaves nothing and frees its column', async () => {
        const { projectId, todo } = await createProject('Archive');
        const tasks: Repository<Task> = inject(repositoryTokenFor(Task));

        const rolledBack: Promise<void> = inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(tenantId, async () => {
            await tasks.dataSource.runInTransaction(async (transaction: Transaction) => {
                await inject(ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.TASK_SERVICE).createTask(
                    projectId,
                    { columnId: todo, title: 'Never stored' },
                    { proposedBy: assistant.userId, transaction }
                );
                // as when recording the decision fails
                throw new Error('The decision was not recorded.');
            }, { maxAttempts: 1 });
        });

        await expect(rolledBack).rejects.toThrow('The decision was not recorded.');
        expect(await findTitles(projectId)).toEqual([]);
        // the lease on the positions of the column ended with the transaction
        await createTask(projectId, todo, 'Stored');
        expect(await findTitles(projectId)).toEqual(['Stored']);
    });

    it('propose again once the share of the project ends', async () => {
        const { projectId, todo } = await createProject('Old website');
        await share(projectId, 'editor');
        expect((await call(manager, 'DELETE', `/projects/${projectId}/shares/${assistant.userId}`)).status).toBe(204);

        const proposed: ToolAnswer = await callTool('projects.tasks.create', { projectId, columnId: todo, title: 'Take it offline' });

        expect(proposed.structuredContent?.status).toBe(ApprovalRequestStatus.PENDING);
        expect(await findTitles(projectId)).toEqual([]);
    });
});
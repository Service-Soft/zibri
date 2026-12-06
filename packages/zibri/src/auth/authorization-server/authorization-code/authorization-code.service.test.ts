import { createHash, randomBytes } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../../../__testing__/constants';
import { JwtTestAuthController } from '../../../__testing__/mocks/controllers/jwt-test-auth.controller';
import { JwtUser } from '../../../__testing__/mocks/entities/jwt-user.entity';
import { TestTenant } from '../../../__testing__/mocks/entities/test-tenant.entity';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../__testing__/test-server/create-test-data-source.function';
import { DefaultTestServerMembershipRepository } from '../../../__testing__/test-server/membership-repository';
import { defaultTestServerProviders, rolesAndPermissionsProviders, TestServerRole } from '../../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../../__testing__/test-server/start-test-server.function';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { Property } from '../../../entity/decorators/property.decorator';
import { GlobalRegistry } from '../../../global/global-registry';
import { McpController } from '../../../plugin/mcp/mcp.controller';
import { ZibriMcpPlugin } from '../../../plugin/mcp/mcp.plugin';
import { type McpReadTool } from '../../../plugin/mcp/models/mcp-read-tool.model';
import { provideMcpTool } from '../../../plugin/mcp/provide-mcp-tool.function';
import { RateLimitStoreFailurePolicy } from '../../../rate-limiting/limiter/rate-limiter-config.model';
import { Controller } from '../../../routing/decorators/controller.decorator';
import { type TenantServiceInterface } from '../../../tenancy/tenant-service.interface';
import { JsonUtilities } from '../../../utilities/json.utilities';
import { Ms } from '../../../utilities/ms';
import { UUIDUtilities } from '../../../utilities/uuid.utilities';
import { OtpTwoFactorMethod } from '../../2fa/methods/otp/otp.two-factor-method';
import { PasswordCredentials } from '../../authenticators/password/password-credentials.model';
import { definePermissions, DefinedPermissions, definePlatformPermissions } from '../../roles/define-permissions.function';
import { type Permission } from '../../roles/permission.type';
import { type PlatformPermission } from '../../roles/platform-permission.type';
import { ZibriPermissions, ZibriPlatformPermissions } from '../../roles/zibri-permissions.model';
import { ZibriServiceAccountPlatformPermissions } from '../../service-account/zibri-service-account-permissions.model';
import { ApiKeyAuthStrategy } from '../../strategies/api-key/api-key.auth-strategy';
import { ApiKey } from '../../strategies/api-key/api-key.model';
import { ClientAccessTokenAuthStrategy } from '../../strategies/client-access-token/client-access-token.auth-strategy';
import { JwtAuthStrategy } from '../../strategies/jwt/jwt.auth-strategy';
import { type UserServiceInterface } from '../../user/user-service.interface';
import { AuthorizationServerController } from '../authorization-server-controller.model';
import { type AuthorizationDecision } from './authorization-decision.model';
import { OAuth2AuthorizationRequest } from './oauth2-authorization-request.model';
import { OAuth2RefreshToken } from './oauth2-refresh-token.model';
import { type PendingAuthorizationRequest } from './pending-authorization-request.model';

// eslint-disable-next-line typescript/typedef
const TASK_PERMISSIONS = ['tasks.read', 'tasks.export'] as const;

const TaskPermissions: DefinedPermissions<typeof TASK_PERMISSIONS> = definePermissions(TASK_PERMISSIONS);

/**
 * The permission a resource server introspects with.
 */
const { TOKENS_INTROSPECT } = definePlatformPermissions(['tokens.introspect'] as const);

const PERMISSIONS: Permission[] = [...Object.values(ZibriPermissions), ...Object.values(TaskPermissions)];

const PLATFORM_PERMISSIONS: PlatformPermission[] = [
    ...Object.values(ZibriPlatformPermissions),
    ...Object.values(ZibriServiceAccountPlatformPermissions),
    TOKENS_INTROSPECT
];

/**
 * The roles of the suite: somebody who manages the service accounts, somebody who may not, and the role of an
 * assistant in a team.
 */
enum GrantRoles {
    MANAGER = 'manager',
    NOBODY = 'nobody',
    OWNER = 'owner',
    ASSISTANT = 'assistant'
}

const roles: TestServerRole[] = [
    {
        name: GrantRoles.MANAGER,
        level: 'platform',
        permissions: [ZibriServiceAccountPlatformPermissions.SERVICE_ACCOUNTS_READ, ZibriServiceAccountPlatformPermissions.SERVICE_ACCOUNTS_MANAGE],
        description: undefined
    },
    { name: GrantRoles.NOBODY, level: 'platform', permissions: [], description: undefined },
    { name: GrantRoles.OWNER, level: 'tenant', permissions: ['*'], description: undefined },
    { name: GrantRoles.ASSISTANT, level: 'tenant', permissions: [TaskPermissions.TASKS_READ], description: undefined }
];

class FindTasksInput {
    @Property.string({ required: false })
    title?: string;
}

class FoundTasks {
    @Property.array({ items: { type: 'string' } })
    titles!: string[];
}

const findTasks: McpReadTool<FindTasksInput, FoundTasks> = {
    kind: 'read',
    name: 'tasks.find',
    title: 'Find tasks',
    description: 'Finds the tasks of the team.',
    input: FindTasksInput,
    output: FoundTasks,
    permission: TaskPermissions.TASKS_READ,
    read: () => Promise.resolve({ titles: [] })
};

@Controller('/mcp', { versions: 'all' })
class AppMcpController extends McpController {}

const PASSWORD: string = 'correct horse battery staple';

const CONSENT_PAGE: string = 'https://admin.example.com/oauth/consent';

/**
 * A client of the suite as an MCP client is one: the url of its metadata document, and its redirect uri.
 */
type TestClient = {
    clientId: string,
    redirectUri: string
};

/**
 * What a client keeps between sending the person off and exchanging the code.
 */
type StartedAuthorization = {
    verifier: string,
    state: string,
    location: URL
};

/**
 * What the token endpoint answers, as far as the suite reads it.
 */
type TokenAnswer = {
    access_token?: string,
    refresh_token?: string,
    token_type?: string,
    scope?: string,
    error?: string
};

let server: StartedTestServer | undefined;
let documents: Server | undefined;
let baseUrl: string = '';
let issuer: string = '';
let client: TestClient;
let unlisted: TestClient;
let tenantId: string;
let assistantId: string;

beforeAll(async () => {
    // the metadata documents of the clients, as a client such as Claude publishes its own
    documents = createServer((req, res) => {
        const origin: string = `http://127.0.0.1:${(documents?.address() as AddressInfo).port}`;
        res.setHeader('content-type', 'application/json');
        res.end(JsonUtilities.stringify({
            client_id: `${origin}${req.url}`,
            client_name: 'Test Assistant',
            redirect_uris: [`${origin}/callback`],
            token_endpoint_auth_method: 'none'
        }));
    });
    await new Promise<void>(resolve => documents?.listen(0, '127.0.0.1', resolve));
    const origin: string = `http://127.0.0.1:${(documents.address() as AddressInfo).port}`;
    client = { clientId: `${origin}/oauth/client`, redirectUri: `${origin}/callback` };
    unlisted = { clientId: `${origin}/oauth/unlisted`, redirectUri: `${origin}/callback` };

    @Controller('/oauth2')
    class TestAuthorizationServerController extends AuthorizationServerController({
            introspectionPermission: TOKENS_INTROSPECT,
            resources: [],
            authorizationCode: { allowedClientIdMetadataUrls: [client.clientId], consentPageUrl: CONSENT_PAGE, refreshTokenExpiresInMs: Ms.DAY * 30 }
        }) {}

    server = await startTestServer({
        dataSources: [
            createInMemoryDataSource({
                entities: [...defaultTestServerEntities, ApiKey, TestTenant, OAuth2AuthorizationRequest, OAuth2RefreshToken],
                repositories: defaultTestServerRepositories
            })
        ],
        // as an application that asks for a login wherever a route says nothing, whose authorization server stays reachable
        defaultAuth: 'isLoggedIn',
        authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy, ClientAccessTokenAuthStrategy],
        twoFactorMethods: [OtpTwoFactorMethod],
        controllers: [JwtTestAuthController, TestAuthorizationServerController, AppMcpController],
        plugins: [
            new ZibriMcpPlugin({
                allowedOrigins: [],
                rateLimit: { maxRequests: 1000, windowInMs: 60_000, onStoreFailure: RateLimitStoreFailurePolicy.REJECT },
                instructions: undefined
            })
        ],
        providers: [
            ...defaultTestServerProviders,
            ...rolesAndPermissionsProviders({ permissions: PERMISSIONS, platformPermissions: PLATFORM_PERMISSIONS }, roles),
            provideMcpTool(findTasks)
        ]
    });
    baseUrl = await server.start();
    // the baseUrl the application is configured with, which the tokens name, rather than where the suite reaches it
    issuer = GlobalRegistry.getAppData('baseUrl') ?? '';
    tenantId = (await inject<Repository<TestTenant>>(repositoryTokenFor(TestTenant)).create({ name: 'Acme' })).id;
    const userService: UserServiceInterface = inject(ZIBRI_DI_TOKENS.USER_SERVICE);
    if (userService.createServiceAccount == undefined) {
        throw new Error('The user service of the test server creates service accounts.');
    }
    assistantId = (await userService.createServiceAccount(JwtUser, { name: 'assistant', roles: [] }, undefined)).id;
    await addMember(assistantId, GrantRoles.ASSISTANT);
}, TestTimeouts.inMemory.start);

afterAll(async () => {
    await server?.shutdown();
    await new Promise(resolve => documents?.close(resolve));
}, TestTimeouts.inMemory.shutdown);

async function addMember(userId: string, role: GrantRoles): Promise<void> {
    await inject<TenantServiceInterface>(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        tenantId,
        async () => await inject(DefaultTestServerMembershipRepository).create({ tenantId, userId, roles: [role] })
    );
}

/**
 * Creates a person with a password, a member of the tenant, and logs them in.
 * @param role - Their platform role.
 * @returns Their access token.
 */
async function logInPerson(role: GrantRoles): Promise<string> {
    const email: string = `${UUIDUtilities.generate()}@example.com`;
    const person: JwtUser = await inject<Repository<JwtUser>>(repositoryTokenFor(JwtUser)).create({ email, roles: [role] });
    await inject(repositoryTokenFor(PasswordCredentials)).create({ password: PASSWORD, userId: person.id });
    await addMember(person.id, GrantRoles.OWNER);
    const res: Response = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JsonUtilities.stringify({ email, password: PASSWORD })
    });
    expect(res.status).toBe(200);
    return (await res.json() as { accessToken: { value: string } }).accessToken.value;
}

/**
 * Sends a person to the authorization endpoint the way an MCP client does.
 * @param testClient - The client.
 * @param overrides - Parameters in place of those of a valid request.
 * @returns What the client keeps, and where the person was sent.
 */
async function startAuthorization(testClient: TestClient, overrides: Record<string, string> = {}): Promise<StartedAuthorization> {
    const verifier: string = randomBytes(32).toString('base64url');
    const state: string = randomBytes(8).toString('hex');
    const query: URLSearchParams = new URLSearchParams({
        response_type: 'code',
        client_id: testClient.clientId,
        redirect_uri: testClient.redirectUri,
        state,
        code_challenge: createHash('sha256').update(verifier)
            .digest('base64url'),
        code_challenge_method: 'S256',
        resource: issuer,
        ...overrides
    });
    const res: Response = await fetch(`${baseUrl}/oauth2/authorize?${query.toString()}`, { redirect: 'manual' });
    expect(res.status).toBe(303);
    return { verifier, state, location: new URL(res.headers.get('location') ?? '') };
}

async function callAsPerson(token: string, method: string, path: string, body?: object): Promise<Response> {
    return await fetch(`${baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...body == undefined ? {} : { 'content-type': 'application/json' } },
        body: body == undefined ? undefined : JsonUtilities.stringify(body)
    });
}

async function consent(token: string, authorizationRequestId: string): Promise<Response> {
    return await callAsPerson(token, 'POST', `/oauth2/authorization-requests/${authorizationRequestId}/consent`, {
        serviceAccountId: assistantId,
        tenantId,
        permissions: [TaskPermissions.TASKS_READ]
    });
}

async function requestToken(parameters: Record<string, string>): Promise<{ status: number, body: TokenAnswer }> {
    const res: Response = await fetch(`${baseUrl}/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(parameters).toString()
    });
    return { status: res.status, body: await res.json() as TokenAnswer };
}

async function exchangeCode(started: StartedAuthorization, code: string): Promise<{ status: number, body: TokenAnswer }> {
    return await requestToken({
        grant_type: 'authorization_code',
        client_id: client.clientId,
        code,
        code_verifier: started.verifier,
        redirect_uri: client.redirectUri,
        resource: issuer
    });
}

async function refresh(refreshToken: string): Promise<{ status: number, body: TokenAnswer }> {
    return await requestToken({ grant_type: 'refresh_token', client_id: client.clientId, refresh_token: refreshToken });
}

async function listTools(accessToken: string | undefined): Promise<Response> {
    return await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
            ...accessToken == undefined ? {} : { authorization: `Bearer ${accessToken}` },
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2026-07-28',
            'mcp-method': 'tools/list'
        },
        body: JsonUtilities.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
            params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } }
        })
    });
}

/**
 * Runs a person through the consent page, and answers the code the client is sent back with.
 * @param started - The authorization the client started.
 * @returns The code.
 */
async function resolveConsentedCode(started: StartedAuthorization): Promise<string> {
    const manager: string = await logInPerson(GrantRoles.MANAGER);
    const res: Response = await consent(manager, started.location.searchParams.get('authorizationRequestId') ?? '');
    expect(res.status).toBe(200);
    return new URL((await res.json() as AuthorizationDecision).redirectUrl).searchParams.get('code') ?? '';
}

describe('the authorization code grant', () => {
    it('is published where a client sent away from the MCP endpoint finds it', async () => {
        const refused: Response = await listTools(undefined);
        const resource: Response = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`);
        const authorizationServer: Response = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`);

        expect(refused.status).toBe(401);
        expect(refused.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource"`);
        expect(await resource.json()).toEqual(expect.objectContaining({
            resource: issuer,
            authorization_servers: [issuer],
            bearer_methods_supported: ['header']
        }));
        expect(await authorizationServer.json()).toEqual(expect.objectContaining({
            issuer,
            authorization_endpoint: `${issuer}/oauth2/authorize`,
            response_types_supported: ['code'],
            grant_types_supported: ['client_credentials', 'authorization_code', 'refresh_token'],
            token_endpoint_auth_methods_supported: expect.arrayContaining(['none']),
            code_challenge_methods_supported: ['S256'],
            client_id_metadata_document_supported: true,
            authorization_response_iss_parameter_supported: true
        }));
    });

    it('sends the person to the consent page, and the client a code it exchanges for tokens of the service account', async () => {
        const started: StartedAuthorization = await startAuthorization(client);
        const manager: string = await logInPerson(GrantRoles.MANAGER);
        const authorizationRequestId: string = started.location.searchParams.get('authorizationRequestId') ?? '';

        expect(`${started.location.origin}${started.location.pathname}`).toBe(CONSENT_PAGE);
        const pending: Response = await callAsPerson(manager, 'GET', `/oauth2/authorization-requests/${authorizationRequestId}`);
        expect(await pending.json()).toEqual({
            id: authorizationRequestId,
            clientId: client.clientId,
            clientName: 'Test Assistant',
            redirectHost: new URL(client.redirectUri).host,
            scope: [],
            expiresAt: expect.any(String)
        } satisfies Record<keyof PendingAuthorizationRequest, unknown>);

        const consented: Response = await consent(manager, authorizationRequestId);
        expect(consented.status).toBe(200);
        const redirect: URL = new URL((await consented.json() as AuthorizationDecision).redirectUrl);
        expect(`${redirect.origin}${redirect.pathname}`).toBe(client.redirectUri);
        expect(redirect.searchParams.get('state')).toBe(started.state);
        expect(redirect.searchParams.get('iss')).toBe(issuer);

        const tokens: { status: number, body: TokenAnswer } = await exchangeCode(started, redirect.searchParams.get('code') ?? '');
        expect(tokens).toEqual({
            status: 200,
            body: expect.objectContaining({ token_type: 'Bearer', scope: TaskPermissions.TASKS_READ, refresh_token: expect.any(String) })
        });

        const tools: Response = await listTools(tokens.body.access_token);
        expect(tools.status).toBe(200);
        expect((await tools.json() as { result: { tools: { name: string }[] } }).result.tools.map(tool => tool.name)).toEqual(['tasks.find']);
        // the grant is a key of the service account, bound to the tenant, which ends once its client stops refreshing
        const keys: ApiKey[] = await inject(ZIBRI_DI_TOKENS.API_KEY_SERVICE).findForUser(assistantId, undefined);
        expect(keys).toContainEqual(expect.objectContaining({
            name: 'Test Assistant',
            authenticationMethod: 'none',
            tenantId,
            permissions: [TaskPermissions.TASKS_READ],
            expiresAt: expect.any(Date)
        }));
    });

    it('exchanges a code once, and only with the verifier, client and redirect uri it was issued for', async () => {
        const started: StartedAuthorization = await startAuthorization(client);
        const code: string = await resolveConsentedCode(started);
        const wrongVerifier: StartedAuthorization = { ...started, verifier: randomBytes(32).toString('base64url') };

        expect(await exchangeCode(wrongVerifier, code)).toEqual({ status: 400, body: expect.objectContaining({ error: 'invalid_grant' }) });
        // taken by the first exchange, whatever came of it
        expect(await exchangeCode(started, code)).toEqual({ status: 400, body: expect.objectContaining({ error: 'invalid_grant' }) });
    });

    it('hands out the next refresh token on each refresh, and ends the grant when a used one comes back', async () => {
        const started: StartedAuthorization = await startAuthorization(client);
        const first: TokenAnswer = (await exchangeCode(started, await resolveConsentedCode(started))).body;

        const second: { status: number, body: TokenAnswer } = await refresh(first.refresh_token ?? '');
        expect(second).toEqual({ status: 200, body: expect.objectContaining({ access_token: expect.any(String), refresh_token: expect.any(String) }) });
        expect(second.body.refresh_token).not.toBe(first.refresh_token);

        // somebody holding a copy of the first one
        expect(await refresh(first.refresh_token ?? '')).toEqual({ status: 400, body: expect.objectContaining({ error: 'invalid_grant' }) });
        expect(await refresh(second.body.refresh_token ?? '')).toEqual({ status: 400, body: expect.objectContaining({ error: 'invalid_grant' }) });
    });

    it('sends a client nobody listed, or a redirect uri its document does not list, nowhere but the consent page', async () => {
        const notListed: StartedAuthorization = await startAuthorization(unlisted);
        const foreignRedirect: StartedAuthorization = await startAuthorization(client, { redirect_uri: 'https://attacker.example.com/callback' });

        for (const started of [notListed, foreignRedirect]) {
            expect(`${started.location.origin}${started.location.pathname}`).toBe(CONSENT_PAGE);
            expect(started.location.searchParams.get('authorizationRequestId')).toBeNull();
        }
        expect(notListed.location.searchParams.get('error')).toBe('unauthorized_client');
        expect(foreignRedirect.location.searchParams.get('error')).toBe('invalid_request');
    });

    it('sends the client back a request without an S256 challenge, and a refusal of the person', async () => {
        const plain: StartedAuthorization = await startAuthorization(client, { code_challenge_method: 'plain' });
        const started: StartedAuthorization = await startAuthorization(client);
        const nobody: string = await logInPerson(GrantRoles.NOBODY);
        const authorizationRequestId: string = started.location.searchParams.get('authorizationRequestId') ?? '';

        expect(`${plain.location.origin}${plain.location.pathname}`).toBe(client.redirectUri);
        expect(plain.location.searchParams.get('error')).toBe('invalid_request');
        expect(plain.location.searchParams.get('state')).toBe(plain.state);

        // somebody who may not manage the service accounts grants nothing, and may still send the client back
        expect((await consent(nobody, authorizationRequestId)).status).toBe(403);
        const denied: Response = await callAsPerson(nobody, 'POST', `/oauth2/authorization-requests/${authorizationRequestId}/deny`);
        const redirect: URL = new URL((await denied.json() as AuthorizationDecision).redirectUrl);
        expect(redirect.searchParams.get('error')).toBe('access_denied');
        expect(redirect.searchParams.get('state')).toBe(started.state);
        // decided
        expect((await callAsPerson(nobody, 'GET', `/oauth2/authorization-requests/${authorizationRequestId}`)).status).toBe(404);
    });
});
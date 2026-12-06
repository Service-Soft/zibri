import { type AuthServiceInterface } from '../auth/auth-service.interface';
import { type CreatedApiKey } from '../auth/strategies/api-key/created-api-key.model';
import { ZIBRI_DI_TOKENS } from '../di/default/zibri-di-tokens.default';
import { inject } from '../di/inject.function';
import { type JwtUser } from './mocks/entities/jwt-user.entity';
import { DefaultTestServerMembershipRepository } from './test-server/membership-repository';

/**
 * A member of a tenant of a test server, calling with an api key.
 */
export type TestMember = {
    /**
     * The id of the user.
     */
    userId: string,
    /**
     * The headers of their calls, with the api key.
     */
    headers: Record<string, string>
};

/**
 * Makes a user a member of a tenant of a test server, with an api key of the tenant carrying what their role does.
 * @param user - The user.
 * @param tenantId - The tenant.
 * @param role - Their role in the tenant.
 * @returns The member.
 */
export async function addTestMember(user: JwtUser, tenantId: string, role: string): Promise<TestMember> {
    await inject(ZIBRI_DI_TOKENS.TENANT_SERVICE).runAs(
        tenantId,
        async () => await inject(DefaultTestServerMembershipRepository).create({ tenantId, userId: user.id, roles: [role] })
    );
    const authService: AuthServiceInterface = inject(ZIBRI_DI_TOKENS.AUTH_SERVICE);
    const created: CreatedApiKey = await authService.createApiKey(
        user.id,
        {
            name: role,
            permissions: await authService.resolveUserPermissions(user, tenantId),
            expiresAt: undefined,
            tenantId,
            clientAuthentication: undefined,
            requireDpop: false
        },
        undefined
    );
    return { userId: user.id, headers: { 'x-api-key': created.key } };
}
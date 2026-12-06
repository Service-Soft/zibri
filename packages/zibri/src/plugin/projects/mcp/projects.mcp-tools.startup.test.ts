import { describe, expect, it } from '@jest/globals';
import { createInMemoryDataSource, InMemoryDataSource } from 'zibri-testing';

import { TestTimeouts } from '../../../__testing__/constants';
import { TestInvitation } from '../../../__testing__/mocks/entities/test-invitation.entity';
import { defaultTestServerEntities, defaultTestServerRepositories } from '../../../__testing__/test-server/create-test-data-source.function';
import { defaultTestServerProviders, rolesAndPermissionsProviders } from '../../../__testing__/test-server/providers';
import { StartedTestServer, startTestServer } from '../../../__testing__/test-server/start-test-server.function';
import { DataSource } from '../../../data-source/decorators/data-source.decorator';
import { MigrationEntity } from '../../../data-source/migration/migration-entity.model';
import { RepositoryClass } from '../../../data-source/repository/repository-class.type';
import { defineProvider } from '../../../di/models/di-provider.model';
import { BaseEntity } from '../../../entity/base-entity.model';
import { Newable } from '../../../types/newable.type';
import { ZibriApprovalPlugin } from '../../approval/approval.plugin';
import { ApprovalDecision } from '../../approval/models/approval-decision.model';
import { ApprovalRequest } from '../../approval/models/approval-request.model';
import { Permissions, PlatformPermissions, projectsOptions, projectsTestEntities, projectsTestRoles } from '../projects.cases';
import { ZibriProjectsPlugin } from '../projects.plugin';
import { ZIBRI_PROJECTS_PLUGIN_DI_TOKENS } from '../projects.tokens';
import { provideProjectsMcpTools } from './projects.mcp-tools';

// the approval requests apart from the tasks, which an approved task cannot be written in the transaction of
@DataSource({ allowOrphan: true })
class ApprovalsDataSource extends InMemoryDataSource {
    override readonly entities: Newable<BaseEntity>[] = [MigrationEntity, ApprovalRequest, ApprovalDecision];
    override readonly repositories: RepositoryClass[] = [];
}

describe('the MCP tools of the projects plugin - starting', () => {
    it('refuse the approval requests in another data source than the projects', async () => {
        const starting: Promise<StartedTestServer> = startTestServer({
            dataSources: [
                createInMemoryDataSource({
                    entities: [...defaultTestServerEntities, ...projectsTestEntities.filter(entity => entity !== TestInvitation)],
                    repositories: defaultTestServerRepositories
                }),
                ApprovalsDataSource
            ],
            plugins: [new ZibriProjectsPlugin(), new ZibriApprovalPlugin()],
            providers: [
                ...defaultTestServerProviders,
                ...rolesAndPermissionsProviders(
                    { permissions: Object.values(Permissions), platformPermissions: Object.values(PlatformPermissions) },
                    projectsTestRoles
                ),
                defineProvider({ token: ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.OPTIONS_INPUT, useValue: projectsOptions }),
                ...provideProjectsMcpTools()
            ]
        });

        await expect(starting).rejects.toThrow('ZibriProjectsPlugin needs ApprovalRequest in the data source of Project, for its approval actions.');
    }, TestTimeouts.inMemory.start);
});
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { ZIBRI_DI_TOKENS } from '../../../di/default/zibri-di-tokens.default';
import { inject } from '../../../di/inject.function';
import { ApprovalActorKind } from '../../approval/models/approval-actor-kind.enum';
import { type ApprovalPolicy } from '../../approval/models/approval-policy.model';
import { type ApprovalRequest } from '../../approval/models/approval-request.model';
import { PROJECT_ROLES, type ProjectRole } from '../models/project-role.model';
import { Project } from '../models/project.model';
import { Task } from '../models/task.model';

/**
 * The name of the policies approving the changes of the work a person gave the proposer, such as an AI assistant: a
 * project shared with it, or a task it is an assignee of.
 */
export const SHARED_OR_ASSIGNED_POLICY_NAME: string = 'shared-or-assigned';

/**
 * The policies approving a proposed change of a project or a task at once, where a person gave the proposer the work:
 * a share of the project, or of a project above it, in at least a role, or an assignment of the task. A permission
 * of the proposer, such as `projects.write`, never approves it, so the work given decides alone.
 */
export abstract class SharedOrAssignedApprovalPolicies {
    /**
     * The policy of a change of a project, such as a new task in it.
     * @param role - The role on the project a share of the proposer needs.
     * @returns The policy.
     */
    // eslint-disable-next-line jsdoc/require-jsdoc
    static forProject<Input extends { projectId: string }>(role: ProjectRole): ApprovalPolicy<Input> {
        return {
            name: SHARED_OR_ASSIGNED_POLICY_NAME,
            approves: async (input: Input, request: ApprovalRequest): Promise<boolean> => {
                return request.proposedByKind === ApprovalActorKind.USER
                    && await this.resolveIsSharedWith(request.proposedBy, input.projectId, role);
            }
        };
    }

    /**
     * The policy of a change of a task, such as a comment on it.
     * @param role - The role on the project of the task a share of the proposer needs, unless it is an assignee.
     * @returns The policy.
     */
    // eslint-disable-next-line jsdoc/require-jsdoc
    static forTask<Input extends { taskId: string }>(role: ProjectRole): ApprovalPolicy<Input> {
        return {
            name: SHARED_OR_ASSIGNED_POLICY_NAME,
            approves: async (input: Input, request: ApprovalRequest): Promise<boolean> => {
                if (request.proposedByKind !== ApprovalActorKind.USER) {
                    return false;
                }
                const task: Task | undefined = await inject<Repository<Task>>(repositoryTokenFor(Task))
                    .findById(input.taskId, { required: false });
                // eslint-disable-next-line unicorn/prefer-ternary
                if (task == undefined) {
                    return false;
                }
                return task.assigneeIds.includes(request.proposedBy)
                    || await this.resolveIsSharedWith(request.proposedBy, task.projectId, role);
            }
        };
    }

    /**
     * Resolves whether a project, or one above it, is shared with a user in at least a role.
     * @param userId - The id of the user.
     * @param projectId - The id of the project.
     * @param role - The role.
     * @returns Whether it is.
     */
    private static async resolveIsSharedWith(userId: string, projectId: string, role: ProjectRole): Promise<boolean> {
        const shared: string | undefined = await inject(ZIBRI_DI_TOKENS.SHARE_SERVICE).resolveRole(Project, projectId, userId);
        return PROJECT_ROLES.findIndex(r => r === shared) >= PROJECT_ROLES.indexOf(role);
    }
}
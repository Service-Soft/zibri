import { AlsUtilities } from '../../../context/als.utilities';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { inject } from '../../../di/inject.function';
import { $ts } from '../../../localization/translate.function';
import { type ApprovalActionDescription } from '../../approval/models/approval-action-description.model';
import { type ApprovalAction } from '../../approval/models/approval-action.model';
import { type ApprovalRunContext } from '../../approval/models/approval-run-context.model';
import { type ApprovedTaskWrite } from '../models/approved-task-write.model';
import { Project } from '../models/project.model';
import { type TaskComment } from '../models/task-comment.model';
import { Task } from '../models/task.model';
import { ZibriProjectsPermissions } from '../models/zibri-projects-permissions.model';
import { ZIBRI_PROJECTS_PLUGIN_DI_TOKENS } from '../projects.tokens';
import { type TaskServiceInterface } from '../services/task-service.interface';
import { ProposedTaskChange } from './proposed-task-change.model';
import { ProposedTaskComment } from './proposed-task-comment.model';
import { ProposedTaskMove } from './proposed-task-move.model';
import { ProposedTask } from './proposed-task.model';
import { SharedOrAssignedApprovalPolicies } from './shared-or-assigned.approval-policies';

/**
 * The names of the approval actions of the tasks, which the MCP tools of the projects plugin propose.
 */
// eslint-disable-next-line typescript/typedef
export const TASK_ACTION_NAMES = {
    CREATE: 'projects.task.create',
    UPDATE: 'projects.task.update',
    MOVE: 'projects.task.move',
    COMMENT: 'projects.task.comment'
} as const;

// eslint-disable-next-line jsdoc/require-jsdoc
function taskService(): TaskServiceInterface {
    return inject(ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.TASK_SERVICE);
}

// what an action describes is read as the proposer sees it, and as the policy approving it does outside a request,
// where nobody's scope sees a row
// eslint-disable-next-line jsdoc/require-jsdoc
function resolveUnscoped(): boolean {
    return AlsUtilities.getCurrentRequestContext() == undefined;
}

// eslint-disable-next-line jsdoc/require-jsdoc
async function findTask(taskId: string): Promise<Task> {
    return await inject<Repository<Task>>(repositoryTokenFor(Task)).findById(taskId, { unscoped: resolveUnscoped() });
}

// eslint-disable-next-line jsdoc/require-jsdoc
async function findProject(projectId: string): Promise<Project> {
    return await inject<Repository<Project>>(repositoryTokenFor(Project)).findById(projectId, { unscoped: resolveUnscoped() });
}

// the approval is the access of the write, whoever or whatever approved it
// eslint-disable-next-line jsdoc/require-jsdoc
function resolveApproved(context: ApprovalRunContext): ApprovedTaskWrite {
    return { proposedBy: context.request.proposedBy, transaction: context.transaction };
}

/**
 * Creates a task in a project. Approved at once for a proposer the project, or one above it, is shared with as editor.
 */
export const createTaskAction: ApprovalAction<ProposedTask, Task> = {
    name: TASK_ACTION_NAMES.CREATE,
    input: ProposedTask,
    permission: ZibriProjectsPermissions.PROJECTS_WRITE,
    proposePermission: ZibriProjectsPermissions.PROJECTS_PROPOSE,
    policies: [SharedOrAssignedApprovalPolicies.forProject('editor')],
    async describe(input: ProposedTask): Promise<ApprovalActionDescription> {
        const project: Project = await findProject(input.projectId);
        return { summary: $ts`Create the task "${input.title}" in the project "${project.name}".` };
    },
    async run(input: ProposedTask, context: ApprovalRunContext): Promise<Task> {
        const { projectId, ...task } = input;
        return await taskService().createTask(projectId, task, resolveApproved(context));
    }
};

/**
 * Changes a task. Approved at once for an assignee of the task, and for a proposer its project is shared with as editor.
 */
export const updateTaskAction: ApprovalAction<ProposedTaskChange, Task> = {
    name: TASK_ACTION_NAMES.UPDATE,
    input: ProposedTaskChange,
    permission: ZibriProjectsPermissions.PROJECTS_WRITE,
    proposePermission: ZibriProjectsPermissions.PROJECTS_PROPOSE,
    policies: [SharedOrAssignedApprovalPolicies.forTask('editor')],
    async describe(input: ProposedTaskChange): Promise<ApprovalActionDescription> {
        const { taskId, ...change } = input;
        const task: Task = await findTask(taskId);
        // against the task as it was proposed: a task changed since is not changed over
        return { summary: $ts`Change the task "${task.title}".`, rows: [{ entity: Task, stored: task, values: change }] };
    },
    async run(input: ProposedTaskChange, context: ApprovalRunContext): Promise<Task> {
        const { taskId, ...change } = input;
        return await taskService().updateTask(taskId, change, resolveApproved(context));
    }
};

/**
 * Moves a task to a column, such as the one of the done tasks. Approved at once like a change of the task.
 */
export const moveTaskAction: ApprovalAction<ProposedTaskMove, Task> = {
    name: TASK_ACTION_NAMES.MOVE,
    input: ProposedTaskMove,
    permission: ZibriProjectsPermissions.PROJECTS_WRITE,
    proposePermission: ZibriProjectsPermissions.PROJECTS_PROPOSE,
    policies: [SharedOrAssignedApprovalPolicies.forTask('editor')],
    async describe(input: ProposedTaskMove): Promise<ApprovalActionDescription> {
        const task: Task = await findTask(input.taskId);
        return {
            summary: $ts`Move the task "${task.title}" to another column.`,
            rows: [{ entity: Task, stored: task, values: { columnId: input.columnId } }]
        };
    },
    async run(input: ProposedTaskMove, context: ApprovalRunContext): Promise<Task> {
        const { taskId, ...move } = input;
        return await taskService().moveTask(taskId, move, resolveApproved(context));
    }
};

/**
 * Comments on a task, as the proposer. Approved at once for an assignee of the task, and for a proposer its project is
 * shared with as commenter or editor.
 */
export const commentOnTaskAction: ApprovalAction<ProposedTaskComment, TaskComment> = {
    name: TASK_ACTION_NAMES.COMMENT,
    input: ProposedTaskComment,
    permission: ZibriProjectsPermissions.PROJECTS_WRITE,
    proposePermission: ZibriProjectsPermissions.PROJECTS_PROPOSE,
    policies: [SharedOrAssignedApprovalPolicies.forTask('commenter')],
    async describe(input: ProposedTaskComment): Promise<ApprovalActionDescription> {
        const task: Task = await findTask(input.taskId);
        return { summary: $ts`Comment on the task "${task.title}": ${input.text}` };
    },
    async run(input: ProposedTaskComment, context: ApprovalRunContext): Promise<TaskComment> {
        // written by whoever proposed it, not by who approved it
        return await taskService().createComment(input.taskId, { text: input.text }, resolveApproved(context));
    }
};
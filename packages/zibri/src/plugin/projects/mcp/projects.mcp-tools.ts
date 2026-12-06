import { type CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { type PaginationResult } from '../../../data-source/models/pagination-result.model';
import { Repository } from '../../../data-source/repository/repository';
import { repositoryTokenFor } from '../../../di/decorators/inject-repository.decorator';
import { inject } from '../../../di/inject.function';
import { type DiProvider } from '../../../di/models/di-provider.model';
import { provideApprovalAction } from '../../approval/provide-approval-action.function';
import { type McpReadTool } from '../../mcp/models/mcp-read-tool.model';
import { type McpTool } from '../../mcp/models/mcp-tool.model';
import { type McpWriteTool } from '../../mcp/models/mcp-write-tool.model';
import { provideMcpTool } from '../../mcp/provide-mcp-tool.function';
import { type Project } from '../models/project.model';
import { type TaskCommentPage } from '../models/task-comment-page.model';
import { Task } from '../models/task.model';
import { ZibriProjectsPermissions } from '../models/zibri-projects-permissions.model';
import { ZIBRI_PROJECTS_PLUGIN_DI_TOKENS } from '../projects.tokens';
import { FindProjectsInput } from './find-projects-input.model';
import { FindTasksInput } from './find-tasks-input.model';
import { FoundProjects } from './found-projects.model';
import { FoundTasks } from './found-tasks.model';
import { type ProposedTaskChange } from './proposed-task-change.model';
import { type ProposedTaskComment } from './proposed-task-comment.model';
import { type ProposedTaskMove } from './proposed-task-move.model';
import { type ProposedTask } from './proposed-task.model';
import { TaskIdInput } from './task-id-input.model';
import { TaskWithComments } from './task-with-comments.model';
import { commentOnTaskAction, createTaskAction, moveTaskAction, updateTaskAction } from './task.approval-actions';

// a page an assistant reads at once, and the most comments of a task it gets
const PAGE_SIZE: number = 50;

// what each tool that writes says of when its change is written
const WRITTEN_WHEN: string = 'It is written at once where a person gave you the work: a project shared with you as editor, '
    + 'or a task you are an assignee of. Anywhere else it becomes an approval request, which a person approves or rejects; '
    + 'the answer says which.';

/**
 * Finds the projects of the tenant the caller sees.
 */
export const findProjectsTool: McpReadTool<FindProjectsInput, FoundProjects> = {
    kind: 'read',
    name: 'projects.projects.find',
    title: 'Find projects',
    description: 'Finds the projects you see, by a part of their name or description, 50 a page.',
    input: FindProjectsInput,
    output: FoundProjects,
    permission: ZibriProjectsPermissions.PROJECTS_READ,
    async read(input: FindProjectsInput): Promise<FoundProjects> {
        const found: PaginationResult<Project> = await inject(ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.PROJECT_SERVICE)
            .findProjects(input.page ?? 1, PAGE_SIZE, { search: input.search, includeArchived: input.includeArchived });
        return { projects: found.items, total: found.totalAmount };
    }
};

/**
 * Finds the tasks of the projects the caller sees.
 */
export const findTasksTool: McpReadTool<FindTasksInput, FoundTasks> = {
    kind: 'read',
    name: 'projects.tasks.find',
    title: 'Find tasks',
    description: 'Finds the tasks of the projects you see: of a project, assigned to you, open or done, due on a day or '
        + 'before it, or by a part of their title or description. The ones due first first, 50 a page.',
    input: FindTasksInput,
    output: FoundTasks,
    permission: ZibriProjectsPermissions.PROJECTS_READ,
    async read(input: FindTasksInput, user: CurrentUser): Promise<FoundTasks> {
        const found: PaginationResult<Task> = await inject(ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.TASK_SERVICE)
            .findTasks(
                input.page ?? 1,
                PAGE_SIZE,
                {
                    projectId: input.projectId,
                    search: input.search,
                    assigneeId: input.assignedToMe === true ? user.id : undefined,
                    done: input.done,
                    dueOnOrBefore: input.dueOnOrBefore
                }
            );
        return { tasks: found.items, total: found.totalAmount };
    }
};

/**
 * Reads a task with its comments.
 */
export const getTaskTool: McpReadTool<TaskIdInput, TaskWithComments> = {
    kind: 'read',
    name: 'projects.tasks.get',
    title: 'Read a task',
    description: 'Reads a task of a project you see, with its first 50 comments.',
    input: TaskIdInput,
    output: TaskWithComments,
    permission: ZibriProjectsPermissions.PROJECTS_READ,
    async read(input: TaskIdInput): Promise<TaskWithComments> {
        const task: Task = await inject<Repository<Task>>(repositoryTokenFor(Task)).findById(input.taskId);
        const comments: TaskCommentPage = await inject(ZIBRI_PROJECTS_PLUGIN_DI_TOKENS.TASK_SERVICE).findComments(task.id, 1, PAGE_SIZE);
        return { task, comments: comments.items };
    }
};

/**
 * Creates a task, at once or as an approval request.
 */
export const createTaskTool: McpWriteTool<ProposedTask> = {
    kind: 'write',
    name: 'projects.tasks.create',
    title: 'Create a task',
    description: `Creates a task in a column of the board of a project. ${WRITTEN_WHEN}`,
    action: createTaskAction
};

/**
 * Changes a task, at once or as an approval request.
 */
export const updateTaskTool: McpWriteTool<ProposedTaskChange> = {
    kind: 'write',
    name: 'projects.tasks.update',
    title: 'Change a task',
    description: `Changes the title, description, due date, assignees or labels of a task. ${WRITTEN_WHEN}`,
    action: updateTaskAction
};

/**
 * Moves a task, at once or as an approval request.
 */
export const moveTaskTool: McpWriteTool<ProposedTaskMove> = {
    kind: 'write',
    name: 'projects.tasks.move',
    title: 'Move a task',
    description: `Moves a task to a column of its board, such as the one of the done tasks, which marks it done. ${WRITTEN_WHEN}`,
    action: moveTaskAction
};

/**
 * Comments on a task, at once or as an approval request.
 */
export const commentOnTaskTool: McpWriteTool<ProposedTaskComment> = {
    kind: 'write',
    name: 'projects.tasks.comment',
    title: 'Comment on a task',
    description: 'Comments on a task. It is written at once on a task you are an assignee of, and in a project shared with '
        + 'you as commenter or editor. Anywhere else it becomes an approval request, which a person approves or rejects; '
        + 'the answer says which.',
    action: commentOnTaskAction
};

/**
 * The MCP tools of the projects plugin, in the order a client lists them.
 */
export const PROJECTS_MCP_TOOLS: McpTool[] = [
    findProjectsTool,
    findTasksTool,
    getTaskTool,
    createTaskTool,
    updateTaskTool,
    moveTaskTool,
    commentOnTaskTool
];

/**
 * Provides the MCP tools of the projects plugin with the approval actions of those that write, for the providers of
 * an application with `ZibriMcpPlugin` and `ZibriApprovalPlugin`.
 * @returns The providers.
 */
export function provideProjectsMcpTools(): DiProvider<unknown>[] {
    return [
        provideApprovalAction(createTaskAction),
        provideApprovalAction(updateTaskAction),
        provideApprovalAction(moveTaskAction),
        provideApprovalAction(commentOnTaskAction),
        ...PROJECTS_MCP_TOOLS.map(tool => provideMcpTool(tool))
    ];
}
import { Property } from '../../../entity/decorators/property.decorator';
import { TaskComment } from '../models/task-comment.model';
import { Task } from '../models/task.model';

/**
 * What the MCP tool `projects.tasks.get` answers: a task with its comments.
 */
export class TaskWithComments {
    /**
     * The task.
     */
    @Property.object({ cls: () => Task })
    task!: Task;

    /**
     * Its comments, the oldest first.
     */
    @Property.array({ items: { type: 'object', cls: () => TaskComment } })
    comments!: TaskComment[];
}
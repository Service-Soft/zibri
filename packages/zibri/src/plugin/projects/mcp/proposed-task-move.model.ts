import { Property } from '../../../entity/decorators/property.decorator';
import { TaskMove } from '../models/task-move.model';

/**
 * A move of a task to a column proposed, such as to the column of the done tasks by an AI assistant through the MCP
 * tool `projects.tasks.move`.
 */
export class ProposedTaskMove extends TaskMove {
    /**
     * The id of the task moved.
     */
    @Property.string({ format: 'uuid' })
    taskId!: string;
}
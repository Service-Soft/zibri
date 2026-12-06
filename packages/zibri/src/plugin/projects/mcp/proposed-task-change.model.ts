import { Property } from '../../../entity/decorators/property.decorator';
import { TaskChange } from '../models/task-change.model';

/**
 * A change of a task proposed, such as by an AI assistant through the MCP tool `projects.tasks.update`.
 */
export class ProposedTaskChange extends TaskChange {
    /**
     * The id of the task changed.
     */
    @Property.string({ format: 'uuid' })
    taskId!: string;
}
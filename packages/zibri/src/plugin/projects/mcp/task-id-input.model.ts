import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `projects.tasks.get` takes.
 */
export class TaskIdInput {
    /**
     * The id of the task.
     */
    @Property.string({ format: 'uuid' })
    taskId!: string;
}
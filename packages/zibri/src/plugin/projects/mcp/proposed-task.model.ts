import { Property } from '../../../entity/decorators/property.decorator';
import { NewTask } from '../models/new-task.model';

/**
 * A task proposed for a project, such as by an AI assistant through the MCP tool `projects.tasks.create`.
 */
export class ProposedTask extends NewTask {
    /**
     * The id of the project the task is created in.
     */
    @Property.string({ format: 'uuid' })
    projectId!: string;
}
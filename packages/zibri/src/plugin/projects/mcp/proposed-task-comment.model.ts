import { Property } from '../../../entity/decorators/property.decorator';
import { NewTaskComment } from '../models/new-task-comment.model';

/**
 * A comment on a task proposed, such as by an AI assistant through the MCP tool `projects.tasks.comment`.
 */
export class ProposedTaskComment extends NewTaskComment {
    /**
     * The id of the task commented on.
     */
    @Property.string({ format: 'uuid' })
    taskId!: string;
}
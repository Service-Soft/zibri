import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `projects.tasks.find` takes.
 */
export class FindTasksInput {
    /**
     * Only the tasks of this project.
     */
    @Property.string({ format: 'uuid', required: false })
    projectId?: string;

    /**
     * A part of the title or description of the tasks.
     */
    @Property.string({ required: false })
    search?: string;

    /**
     * Only the tasks assigned to the caller.
     */
    @Property.boolean({ required: false })
    assignedToMe?: boolean;

    /**
     * Only the done tasks, or only the open ones.
     */
    @Property.boolean({ required: false })
    done?: boolean;

    /**
     * Only the tasks due on this day or before it.
     */
    @Property.date({ required: false })
    dueOnOrBefore?: Date;

    /**
     * The page of the tasks, from 1. 1 by default.
     */
    @Property.number({ format: 'integer', min: 1, required: false })
    page?: number;
}
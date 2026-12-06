import { Property } from '../../../entity/decorators/property.decorator';
import { Task } from '../models/task.model';

/**
 * What the MCP tool `projects.tasks.find` answers.
 */
export class FoundTasks {
    /**
     * The tasks of the page, the ones due first first.
     */
    @Property.array({ items: { type: 'object', cls: () => Task } })
    tasks!: Task[];

    /**
     * How many tasks the search finds on every page.
     */
    @Property.number({ format: 'integer' })
    total!: number;
}
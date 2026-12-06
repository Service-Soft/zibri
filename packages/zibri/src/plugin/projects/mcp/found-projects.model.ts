import { Property } from '../../../entity/decorators/property.decorator';
import { Project } from '../models/project.model';

/**
 * What the MCP tool `projects.projects.find` answers.
 */
export class FoundProjects {
    /**
     * The projects of the page, by name.
     */
    @Property.array({ items: { type: 'object', cls: () => Project } })
    projects!: Project[];

    /**
     * How many projects the search finds on every page.
     */
    @Property.number({ format: 'integer' })
    total!: number;
}
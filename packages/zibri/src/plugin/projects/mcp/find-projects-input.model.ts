import { Property } from '../../../entity/decorators/property.decorator';

/**
 * What the MCP tool `projects.projects.find` takes.
 */
export class FindProjectsInput {
    /**
     * A part of the name or description of the projects.
     */
    @Property.string({ required: false })
    search?: string;

    /**
     * Whether archived projects are found as well. False by default.
     */
    @Property.boolean({ required: false })
    includeArchived?: boolean;

    /**
     * The page of the projects, from 1. 1 by default.
     */
    @Property.number({ format: 'integer', min: 1, required: false })
    page?: number;
}
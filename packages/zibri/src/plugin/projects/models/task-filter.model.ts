/**
 * Which tasks `findTasks` of the task service answers, of the projects the caller sees. Each property narrows the
 * list when given.
 */
export type TaskFilter = {
    /**
     * Only the tasks of this project.
     */
    projectId?: string,
    /**
     * Only the tasks whose title or description contains this text, in any case.
     */
    search?: string,
    /**
     * Only the tasks assigned to this user.
     */
    assigneeId?: string,
    /**
     * Only the tasks due on this day or before it.
     */
    dueOnOrBefore?: Date,
    /**
     * Only the tasks that are done, in a column whose tasks are done, or with false only the ones that are not.
     */
    done?: boolean,
    /**
     * Whether the tasks of archived projects are listed as well. They are left out by default.
     */
    includeArchived?: boolean
};
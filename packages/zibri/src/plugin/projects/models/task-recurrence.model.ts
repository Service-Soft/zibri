import { Recurrence } from '../../../recurrence/recurrence.model';

/**
 * When a recurring task is due, counted from its `startsOn`, see {@link Recurrence}.
 */
// a class of its own rather than Recurrence itself, so that the schema of the routes of recurring tasks keeps its name
export class TaskRecurrence extends Recurrence {}
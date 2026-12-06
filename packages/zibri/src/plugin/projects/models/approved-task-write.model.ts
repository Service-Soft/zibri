import { type Transaction } from '../../../data-source/transaction/transaction.model';

/**
 * A write of the task service that an approval request approved: by a person holding the permission of its action, or
 * by a policy, such as the one of the work given to an AI assistant. The approval is the access, so the write is not
 * checked against the role of the caller, and it reaches the rows of the tenant past what the caller sees, as there
 * is no caller outside a request.
 */
export type ApprovedTaskWrite = {
    /**
     * The id of whoever proposed it, who writes a comment.
     */
    proposedBy: string,
    /**
     * The transaction the decision of the request is recorded in, which the write is made in, so that the two are
     * stored both or neither. Its events and the updates of the board follow its commit.
     */
    transaction: Transaction
};
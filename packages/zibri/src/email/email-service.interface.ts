import { type RepositoryTransaction } from '../data-source/transaction/repository-transaction.type';
import { QueueEmailData } from './models/create-email-data.model';

/**
 * Interface for a email service.
 */
export interface EmailServiceInterface {
    /**
     * Queues a new email.
     * @param data - The email.
     * @param transaction - An optional transaction to queue it in: it is sent once the transaction is committed, and
     * never when it is rolled back, such as the mail of what the transaction writes.
     */
    queue: (data: QueueEmailData, transaction?: RepositoryTransaction) => Promise<void>,
    /**
     * Sends some of the queued emails.
     * @returns True when there are still resources available to send new emails, false otherwise.
     */
    sendQueuedEmails: () => Promise<boolean>,
    /**
     * Deletes the failed emails older than the configured `failedRetentionInMs`.
     * @returns How many emails were deleted.
     */
    deleteExpiredFailedEmails: () => Promise<number>,
    /**
     * Deletes the emails of a tenant that wait to be sent, such as once it is deactivated.
     * @returns How many emails were deleted.
     */
    // TODO 4.0: required, which a service of your own would have had to add in a minor release
    deleteQueuedEmails?: (tenantId: string) => Promise<number>
}
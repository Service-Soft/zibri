/**
 * Thrown by a transmitter that knows the E-Bilanz did not reach the tax administration, such as when the certificate
 * could not be read or the program sending it never started. The transmission is recorded as `failed` with
 * `mayHaveBeenSent` false, and can be sent again. Any other error a transmitter throws records it as one that may
 * have been sent. The record keeps the paragraphs of the error, a diagnosis of several paragraphs passed as an array,
 * and those of what failed, passed as the `cause`.
 */
export class EBilanzNotSentError extends Error {
    /**
     * What failed, a paragraph each: those passed, or the lines of the message.
     */
    readonly paragraphs: string[];

    constructor(message: string | readonly string[], options?: ErrorOptions) {
        // eslint-disable-next-line unicorn/custom-error-definition
        super(typeof message === 'string' ? message : message.join('\n'), options);
        this.name = 'EBilanzNotSentError';
        // the lines of a message, as the record kept them before an error could name its paragraphs
        this.paragraphs = typeof message === 'string' ? message.split('\n') : [...message];
    }
}
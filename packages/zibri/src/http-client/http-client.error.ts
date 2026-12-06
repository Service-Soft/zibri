import { OmitStrict } from '../types/omit-strict.type';
import { HttpClientMethod } from './http-client-method.type';
import { HttpClientResponse } from './http-client-response.model';

/**
 * Data of the http request that was sent.
 */
export type HttpClientErrorRequestData = {
    /**
     * The request method.
     */
    method: HttpClientMethod,
    /**
     * The body of the request.
     */
    body: unknown,
    /**
     * The headers of the request.
     */
    headers: Record<string, unknown>,
    /**
     * The full url of the request.
     */
    url: string
};

/**
 * Data of the http response that was received.
 */
export type HttpClientErrorResponseData = OmitStrict<HttpClientResponse<unknown, Record<string, unknown>>, 'rawBody'>;

/**
 * Options for creating a http client error.
 */
export type HttpClientErrorOptions = {
    /**
     * The data of the response, if one could be received.
     */
    responseData: HttpClientErrorResponseData | undefined,
    /**
     * The data of the request, if one could be made.
     */
    requestData: HttpClientErrorRequestData | undefined,
    /**
     * Whether the request may have reached the server. Defaults to true.
     */
    mayHaveBeenSent?: boolean
};

/**
 * Error that is thrown when a request from the http client didn't work.
 */
export class HttpClientError extends Error {
    /**
     * The data of the response, if one could be received.
     */
    readonly responseData?: HttpClientErrorResponseData;
    /**
     * The data of the request, if one could be made.
     */
    readonly requestData?: HttpClientErrorRequestData;
    /**
     * Whether the request may have reached the server, and been carried out with only its answer lost. False only
     * when no connection to the server was ever made, such as when it was refused or its name did not resolve: then
     * nothing was sent, and sending the request again does not do anything twice.
     */
    readonly mayHaveBeenSent: boolean;

    constructor(
        message: string,
        data: HttpClientErrorOptions,
        options?: ErrorOptions
    ) {
        super(message, options);
        this.name = 'HttpClientError';
        this.responseData = data.responseData;
        this.requestData = data.requestData;
        this.mayHaveBeenSent = data.mayHaveBeenSent ?? true;

        Object.defineProperty(this, 'message', { enumerable: true });
    }
}

/**
 * Check whether or not the given value is a http client error.
 * @param value - The value to check.
 * @returns True when the values name is 'HttpClientError', false otherwise.
 */
export function isHttpClientError(value: unknown): value is HttpClientError {
    return typeof value === 'object' && value != undefined && 'name' in value && value.name === 'HttpClientError';
}
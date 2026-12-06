import { XmlString } from '../document/xml-string.type';
import { KnownHeader } from '../http/known-header.enum';
import { MimeType } from '../http/mime-type.enum';
import { HeaderParamMetadataInput } from '../routing/decorators/param.decorator';
import { HeaderMetaObjectToParamsObject, HeaderMetaInputObjectToMetaObject } from '../routing/route-configuration.model';
import { Newable } from '../types/newable.type';
import { OmitStrict } from '../types/omit-strict.type';
import { FetchForLibraryOptions } from './fetch-for-library-options.model';
import { HttpClientIdempotencyKey } from './http-client-idempotency-key.model';
import { HttpClientMethod } from './http-client-method.type';
import { HttpClientDispatcher } from './http-client-options.model';
import { HttpClientRedirect } from './http-client-redirect.model';
import { HttpClientResponse, HttpClientResponseBodyInput } from './http-client-response.model';
import { type HttpClientResult } from './http-client-result.type';

/**
 * Possible values to send as headers when using the http client.
 */
export type HttpClientHeaderValue = string | string[] | number | boolean | undefined;

/**
 * Mime types that HttpClient knows how to build a request body for.
 */
export type HttpClientRequestBodyMimeType = MimeType.JSON
    | MimeType.XML
    | MimeType.FORM_URL_ENCODED
    | MimeType.FORM_DATA
    | MimeType.OCTET_STREAM;

/**
 * What a request body is for the mime type it is sent as: a well formed document for xml, like one written with
 * `XmlUtilities.generateFrom`, and whatever the client can send for anything else.
 */
export type HttpClientRequestBody<RequestBodyType extends HttpClientRequestBodyMimeType> = RequestBodyType extends MimeType.XML
    ? XmlString
    : unknown;

/**
 * Options for sending a http request with the client.
 */
export type HttpOptions<
    T extends object,
    QueryParamsObject extends Record<string, unknown>,
    HeaderParamsObject extends Record<string, HttpClientHeaderValue>,
    ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput>,
    IsArray extends boolean,
    ResponseBody extends HttpClientResponseBodyInput<T, IsArray>,
    RequestBodyType extends HttpClientRequestBodyMimeType
> = {
    /**
     * The query parameters of the request, as an object.
     */
    query: QueryParamsObject,
    /**
     * The header parameters of the request, as an object.
     */
    headers: HeaderParamsObject,
    /**
     * The timeout for the request in ms.
     */
    timeoutInMs: number,
    /**
     * The amount of times that the request should be attempted before finally failing.
     * Defaults to 1.
     */
    attempts: number,
    /**
     * The key that lets the server tell a repeated request from a new one.
     *
     * A POST or PATCH with one is attempted again after a failure that may have reached the server,
     * like a PUT. Without one, only after a 429 or 503.
     */
    idempotencyKey: HttpClientIdempotencyKey,
    /**
     * What this one request is sent over, replacing whatever the application configured.
     *
     * For the destination that needs different egress from everything else - a partner reached over
     * mutual tls, or one endpoint that must bypass the proxy. It *replaces* the configured one, and
     * nothing of the two is merged.
     *
     * Everything sent the same way belongs on `HttpClientOptions.dispatcher` instead, so that a
     * proxy or a CA bundle is stated once.
     */
    // replaces rather than merges, because a dispatcher is one connection policy and half of two is
    // not a policy
    dispatcher: HttpClientDispatcher,
    /**
     * What this request does when it is answered with a redirect, in place of the application's
     * `HttpClientOptions.redirect`.
     */
    redirect: HttpClientRedirect,
    /**
     * Validates where a redirect leads before it is followed, for a request sent on somebody else's
     * behalf that may not reach every host, such as one to an endpoint a tenant configured.
     *
     * Called for every redirect that `redirect` lets through, before anything is sent to where it leads.
     * A redirect it throws for is not followed, and the request fails with an `HttpClientError` carrying
     * the redirect, its message naming why.
     */
    validateRedirect: (to: URL) => Promise<void>,
    /**
     * Ends the call once it aborts, with its reason, as the deadline of the request the call is sent
     * while handling does. For work outside any request, such as a job that gives up.
     */
    signal?: AbortSignal,
    /**
     * The mime type that the request body should be sent as.
     *
     * Defaults to using the request's Content-Type header if set, falling back to treating the body as JSON otherwise.
     * An xml body is an `XmlString`.
     */
    requestBodyType: RequestBodyType,
    /**
     * Definition on how the response body should look like. Can either be a class that defines the structure of the body,
     * a full body metadata definition, or several shapes the body can be one of.
     *
     * THIS ALSO ACTUALLY VALIDATES THE RESPONSE.
     */
    responseBody: ResponseBody,
    /**
     * Definition of the expected response headers. Also handles validating them.
     */
    responseHeaders: ResponseHeaderMetaInputObject
};

/**
 * Input for creating http options.
 */
export type HttpOptionsInput<
    T extends object,
    QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
    HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
    ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
    IsArray extends boolean = false,
    ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = Newable<T>,
    RequestBodyType extends HttpClientRequestBodyMimeType = HttpClientRequestBodyMimeType
> = Partial<HttpOptions<T, QueryParamsObject, HeaderParamsObject, ResponseHeaderMetaInputObject, IsArray, ResponseBody, RequestBodyType>>;

/**
 * Input for the options of a request whose response has no body, like a HEAD request.
 */
export type HttpOptionsWithoutResponseBodyInput<
    QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
    HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
    ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>
> = OmitStrict<
    HttpOptionsInput<object, QueryParamsObject, HeaderParamsObject, ResponseHeaderMetaInputObject, false, never>,
    'responseBody' | 'requestBodyType'
>;

/**
 * Interface for a http client.
 */
export interface HttpClientInterface {
    /**
     * Sends a request the way the global `fetch` does, for handing to a library that takes a fetch
     * function of its own. Use `get`, `post` and the others for your own requests.
     *
     * Goes out with the application's dispatcher, deadline and response size limit, like every other
     * request of the client, unless the options allow a larger response. The body is read before the
     * response is handed back, and a status that is not ok is a response like any other, not an
     * error.
     */
    fetchForLibrary: (url: string, init: RequestInit, options?: FetchForLibraryOptions) => Promise<Response>,
    /**
     * Sends a http post request.
     */
    post: <
        T extends object,
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never,
        RequestBodyType extends HttpClientRequestBodyMimeType = HttpClientRequestBodyMimeType
    >(
        url: string,
        body: NoInfer<HttpClientRequestBody<RequestBodyType>>,
        options?: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody,
            RequestBodyType
        >
    ) => Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>,
    /**
     * Sends a http get request.
     */
    get: <
        T extends object,
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never
    >(
        url: string,
        options?: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody
        >
    ) => Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>,
    /**
     * Sends a http put request.
     */
    put: <
        T extends object,
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never,
        RequestBodyType extends HttpClientRequestBodyMimeType = HttpClientRequestBodyMimeType
    >(
        url: string,
        body: NoInfer<HttpClientRequestBody<RequestBodyType>>,
        options?: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody,
            RequestBodyType
        >
    ) => Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>,
    /**
     * Sends a http patch request.
     */
    patch: <
        T extends object,
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never,
        RequestBodyType extends HttpClientRequestBodyMimeType = HttpClientRequestBodyMimeType
    >(
        url: string,
        body: NoInfer<HttpClientRequestBody<RequestBodyType>>,
        options?: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody,
            RequestBodyType
        >
    ) => Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>,
    /**
     * Sends a http head request: the headers a get request would be answered with, without the body.
     */
    head: <
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>
    >(
        url: string,
        options?: HttpOptionsWithoutResponseBodyInput<QueryParamsObject, HeaderParamsObject, ResponseHeaderMetaInputObject>
    ) => Promise<HttpClientResponse<
        undefined,
        HeaderMetaObjectToParamsObject<HeaderMetaInputObjectToMetaObject<ResponseHeaderMetaInputObject>>
    >>,
    /**
     * Sends a http options request.
     */
    options: <
        T extends object,
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never
    >(
        url: string,
        options?: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody
        >
    ) => Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>,
    /**
     * Sends a http delete request.
     */
    delete: <
        T extends object,
        QueryParamsObject extends Record<string, unknown> = Record<string, string | undefined>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue> = Partial<Record<KnownHeader, HttpClientHeaderValue>>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput> = Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never
    >(
        url: string,
        options?: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody
        >
    ) => Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>,
    /**
     * Sends a request with the given data, with a method of HTTP or of WebDAV, such as `WebDavMethod.PROPFIND`.
     */
    // a method rather than a property holding a function, which is checked bivariantly: a client of 3.2, whose
    // request takes an HttpMethod alone, still implements it. Only WebDavClient, and what is built on it, hands it a
    // WebDavMethod.
    // TODO 4.0: a property, as the other members
    // eslint-disable-next-line typescript/method-signature-style
    request<
        T extends object,
        QueryParamsObject extends Record<string, unknown>,
        HeaderParamsObject extends Record<string, HttpClientHeaderValue>,
        ResponseHeaderMetaInputObject extends Record<string, HeaderParamMetadataInput>,
        IsArray extends boolean = false,
        ResponseBody extends HttpClientResponseBodyInput<T, IsArray> = never,
        RequestBodyType extends HttpClientRequestBodyMimeType = HttpClientRequestBodyMimeType
    >(
        method: HttpClientMethod,
        url: string,
        requestBody: NoInfer<HttpClientRequestBody<RequestBodyType>>,
        options: HttpOptionsInput<
            T,
            QueryParamsObject,
            HeaderParamsObject,
            ResponseHeaderMetaInputObject,
            IsArray,
            ResponseBody,
            RequestBodyType
        > | undefined
    ): Promise<HttpClientResult<T, ResponseHeaderMetaInputObject, ResponseBody, IsArray>>
}
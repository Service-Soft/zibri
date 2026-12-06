import assert from 'node:assert';

import type { Namespace, Server, ServerOptions, Socket } from 'socket.io';

import { ZibriApplication } from '../../application/application';
import { type AuthServiceInterface } from '../../auth/auth-service.interface';
import { type CurrentUser } from '../../auth/decorators/current-user.decorator';
import { CredentialEntity } from '../../auth/strategies/credential-entity.model';
import { type UserServiceInterface } from '../../auth/user/user-service.interface';
import { AlsUtilities } from '../../context/als.utilities';
import { ZIBRI_REQUEST_CONTEXT_TOKENS } from '../../context/request/request-context-token.model';
import { WebsocketRequestContext } from '../../context/request/websocket-request.context';
import { DataSourceInterface } from '../../data-source/data-sources/data-source.interface';
import { isPubSubDataSource } from '../../data-source/data-sources/pub-sub-data-source.interface';
import { WhereFilter } from '../../data-source/models/where/where-filter.model';
import { Repository } from '../../data-source/repository/repository';
import { type RepositoryTransaction } from '../../data-source/transaction/repository-transaction.type';
import { EntityWriteObserverRegistry } from '../../data-source/write-observers/entity-write-observer.registry';
import { repositoryTokenFor } from '../../di/decorators/inject-repository.decorator';
import { Inject } from '../../di/decorators/inject.decorator';
import { Injectable } from '../../di/decorators/injectable.decorator';
import { ZIBRI_DI_TOKENS } from '../../di/default/zibri-di-tokens.default';
import { getDiTokenName } from '../../di/get-di-token-name.function';
import { getRegisteredProvidersOfVariant } from '../../di/get-registered-providers-of-variant.function';
import { inject } from '../../di/inject.function';
import { DiProvider } from '../../di/models/di-provider.model';
import { DiVariants } from '../../di/models/di-variant.model';
import { fileSizeToBytes } from '../../entity/models/file-property-metadata.model';
import { ErrorUtilities } from '../../error-handling/error.utilities';
import { BadRequestError } from '../../error-handling/errors/bad-request.error';
import { ForbiddenError } from '../../error-handling/errors/forbidden.error';
import { HttpError } from '../../error-handling/errors/http.error';
import { NotFoundError } from '../../error-handling/errors/not-found.error';
import { UnauthorizedError } from '../../error-handling/errors/unauthorized.error';
import { InternalError } from '../../error-handling/internal-error.model';
import { AfterAppInit } from '../../global/after-app-init.interface';
import { BeforeAppShutdown } from '../../global/before-app-shutdown.interface';
import { GlobalRegistry } from '../../global/global-registry';
import { OnAppInit } from '../../global/on-app-init.interface';
import { RouteRegistry, RouteRegistryData } from '../../global/route-registry/route.registry';
import { resolveSocketIoCors } from '../../http/cors.middleware';
import { HandlerTimeout } from '../../http/handler-timeout.type';
import { HttpServerLimits } from '../../http/http-server-limits.model';
import { HttpStatus } from '../../http/http-status.enum';
import { KnownHeader } from '../../http/known-header.enum';
import { MimeType } from '../../http/mime-type.enum';
import { MimeTypeUtilities } from '../../http/mime-type.utilities';
import { RequestDeadlineUtilities } from '../../http/request-deadline.utilities';
import { $ts } from '../../localization/translate.function';
import { errorToLoggedError } from '../../logging/error-to-logged-error.function';
import { type LoggerInterface } from '../../logging/logger.interface';
import { Route } from '../../routing/controller-route-configuration.model';
import { BodyMetadata } from '../../routing/decorators/body-metadata.model';
import { resolveMaxBodySize } from '../../routing/decorators/body.decorator';
import { RouteParamUtilities } from '../../routing/route-param.utilities';
import { BaseMembership } from '../../tenancy/membership/base-membership.model';
import { ChangedMembership } from '../../tenancy/membership/changed-membership.model';
import { type MembershipServiceInterface } from '../../tenancy/membership/membership-service.interface';
import { type BaseTenantDefinition } from '../../tenancy/tenant-definition/base-tenant-definition.model';
import { type TenantServiceInterface } from '../../tenancy/tenant-service.interface';
import { validateRequestTenant } from '../../tenancy/validate-request-tenant.function';
import { TraceSpanKind } from '../../tracing/trace-span-kind.enum';
import { TraceSpanStatus } from '../../tracing/trace-span-status.enum';
import { TracingUtilities } from '../../tracing/tracing.utilities';
import { isNewable, Newable } from '../../types/newable.type';
import { MetadataUtilities } from '../../utilities/metadata.utilities';
import { optionalPeer } from '../../utilities/optional-peer.function';
import { SemVerVersion } from '../../utilities/sem-ver.utilities';
import { UUIDUtilities } from '../../utilities/uuid.utilities';
import { validateEntitiesRegistered } from '../../utilities/validate-entities-registered.function';
import { type ValidationServiceInterface } from '../../validation/validation-service.interface';
import { RouteWithVersionData } from '../../versioning/route-with-version-data.model';
import { SupportedVersionsOptions } from '../../versioning/supported-versions-options.model';
import { Version } from '../../versioning/version.model';
import { type VersioningServiceInterface } from '../../versioning/versioning-service.interface';
import { type DataSourceWebsocketAdapter, type DataSourceWebsocketAdapterConstructor, dataSourceWebsocketAdapterClass } from '../data-source.websocket-adapter';
import { WebsocketControllerData } from '../decorators/websocket-controller.decorator';
import { JsonSocketIoEncoder } from '../json.socket-io-encoder';
import { messageSizeLimitingWebSocketServerClass } from '../message-size/message-size-limiting-web-socket-server.function';
import { PollingMessageSizeGuard } from '../message-size/polling-message-size.guard';
import { WebsocketMessageRefusal } from '../message-size/websocket-message-size.scanner';
import { SocketIOWebsocketConnection } from '../models/connection/socket-io-websocket-connection.model';
import { SentWebsocketMessage } from '../models/sent-websocket-message.model';
import { WebsocketAnswer } from '../models/websocket-answer.model';
import { WebsocketChannel } from '../models/websocket-channel.model';
import { WebsocketControllerRouteConfiguration } from '../models/websocket-controller-route-configuration.model';
import { LooseWebsocketEvent, WebsocketEvent } from '../models/websocket-event.enum';
import { WebsocketMessageSequence } from '../models/websocket-message-sequence.model';
import { WebsocketMessage, CreateWebsocketMessageData, WebsocketRecipientType } from '../models/websocket-message.model';
import { type WebsocketOptions, type WebsocketOptionsInput } from '../models/websocket-options.model';
import { WebsocketRequest, WebsocketRequestWithConnection } from '../models/websocket-request.model';
import { WebsocketResponseHandler } from '../models/websocket-response.model';
import { WebsocketTenantDeactivated } from '../models/websocket-tenant-deactivated.model';
import { WebsocketMessageCleanupCronJob } from '../websocket-message-cleanup.cron-job';
import { WebsocketReplayUtilities } from '../websocket-replay.utilities';
import { DeactivatedUserWriteObserver } from '../write-observers/deactivated-user.write-observer';
import { EndedLoginWriteObserver } from '../write-observers/ended-login.write-observer';
import { TenantDeactivationWriteObserver } from '../write-observers/tenant-deactivation.write-observer';
import { TenantRoomWriteObserver } from '../write-observers/tenant-room.write-observer';
import { WebsocketSendData, WebsocketSendToAllData, WebsocketSendToChannelData, WebsocketServiceInterface } from './websocket-service.interface';

/**
 * Names the room a channel's messages are delivered through.
 *
 * By id rather than by name: a name is unique within a tenant only, and two tenants' channels of one
 * name would otherwise share a room.
 * @param channel - The channel.
 * @returns The room.
 */
function channelRoomOf(channel: WebsocketChannel): string {
    return `zibri.channel:${channel.id}`;
}

/**
 * Names the room a tenant's broadcasts are delivered through, which holds the connections of its members.
 * @param tenantId - The tenant.
 * @returns The room.
 */
function tenantRoomOf(tenantId: string): string {
    return `zibri.tenant:${tenantId}`;
}

/**
 * Names the room holding every connection of one user, on every instance.
 * @param userId - The user.
 * @returns The room.
 */
function userRoomOf(userId: string): string {
    return `zibri.user:${userId}`;
}

/**
 * The event one instance tells the others with that logins of users have ended.
 */
const ENDED_LOGINS_EVENT: string = 'zibri.ended-logins';

/**
 * The event one instance asks the others with to collect what their connections answer to a message.
 */
const ASK_FOR_ANSWERS_EVENT: string = 'zibri.ask-for-answers';

/**
 * The event an instance sends what its connections answered back with.
 */
const ANSWERS_EVENT: string = 'zibri.answers';

/**
 * How much longer than a connection may take to answer the asking instance waits for the others: for
 * the question to reach them, and their answers to come back.
 */
const ANSWERS_TRAVEL_IN_MS: number = 1000;

/**
 * What another instance is asked to collect the answers of its connections for.
 */
type AnswersRequest = {
    /**
     * Matches the answers to the question.
     */
    requestId: string,
    /**
     * The room whose connections are asked, every connection of the instance when undefined.
     */
    room: string | undefined,
    /**
     * The event to send the message as.
     */
    event: string,
    /**
     * The message.
     */
    message: SentWebsocketMessage
};

/**
 * What one instance sends back: the answers of its connections.
 */
type AnswersReply = {
    /**
     * The question they answer.
     */
    requestId: string,
    /**
     * The answers.
     */
    answers: WebsocketAnswer[]
};

/**
 * The answers of the other instances, while they are still being waited for.
 */
type PendingAnswers = {
    /**
     * What has arrived so far.
     */
    answers: WebsocketAnswer[],
    /**
     * How many instances have not sent theirs yet.
     */
    missingInstances: number,
    /**
     * Stops waiting, and hands over what has arrived.
     */
    finish: () => void
};

/**
 * Narrows what another instance asked for.
 * @param value - What arrived.
 * @returns Whether it is a request for answers.
 */
function isAnswersRequest(value: unknown): value is AnswersRequest {
    return typeof value === 'object' && value != undefined
        && 'requestId' in value && typeof value.requestId === 'string'
        // undefined is not written into json, so a room of every connection arrives as no room at all
        && (!('room' in value) || typeof value.room === 'string')
        && 'event' in value && typeof value.event === 'string'
        && 'message' in value && typeof value.message === 'object' && value.message != undefined;
}

/**
 * Narrows what another instance sent back.
 * @param value - What arrived.
 * @returns Whether it is a reply with answers.
 */
function isAnswersReply(value: unknown): value is AnswersReply {
    return typeof value === 'object' && value != undefined
        && 'requestId' in value && typeof value.requestId === 'string'
        && 'answers' in value && Array.isArray(value.answers);
}

/**
 * Narrows the `headers` a client sent in the `auth` of its handshake.
 * @param value - What arrived.
 * @returns Whether it is none, or an object of strings.
 */
function isHandshakeHeaders(value: unknown): value is Record<string, string> | undefined {
    return value === undefined || (typeof value === 'object' && value != undefined && !Array.isArray(value)
        && Object.values(value).every(header => typeof header === 'string'));
}

/**
 * The longest delay a timer holds, about 24 days. A credential expiring later is checked then, and
 * its check is scheduled again.
 */
const MAX_TIMER_DELAY_IN_MS: number = 2_147_483_647;

/**
 * Handler for dealing with an incoming websocket message.
 */
type SocketIOWebsocketHandler = (
    connection: SocketIOWebsocketConnection,
    req: WebsocketRequest,
    responseHandler: WebsocketResponseHandler | undefined
) => unknown | Promise<unknown>;

/**
 * Default implementation for handling websockets.
 * Uses socket.io under the hood.
 */
@Injectable({ register: 'onUse' })
// eslint-disable-next-line stylistic/max-len
export class WebsocketService implements WebsocketServiceInterface<SocketIOWebsocketConnection>, OnAppInit, AfterAppInit, BeforeAppShutdown {
    /**
     * Absent for an application that declares no websockets, which is the one that never starts a
     * server. Read through `server` wherever one is required.
     */
    private socketServer?: Server;
    private readonly allEventRoutes: RouteWithVersionData[] = [];
    private readonly websocketHandlers: Record<string, SocketIOWebsocketHandler | undefined> = {};
    // which connections are in a channel is read off the channel's room rather than kept in a list
    // of its own: a socket that closes or is moved out of a tenant leaves its rooms, and a list beside
    // them kept every connection that had ever joined. The connections of a user are read off the
    // user's room the same way. By socket id, so a connect or disconnect finds its own connection
    // without looking at all the others, which a reconnect storm would do once per socket
    private readonly connections: Map<string, SocketIOWebsocketConnection> = new Map();
    /**
     * The messages currently being handled, so a client that goes away can be answered for.
     *
     * A set rather than a map by connection, because every message leaves it again in a `finally`
     * and a map would need its own emptying when the last message of a connection is over.
     */
    private readonly inFlight: Set<WebsocketRequestContext> = new Set();
    /**
     * The answers this instance is waiting for from the others, by the request they belong to.
     */
    private readonly pendingAnswers: Map<string, PendingAnswers> = new Map();
    /**
     * When each connection's credential is checked again, by the id of the connection: at its expiry.
     */
    private readonly expiryChecks: Map<string, NodeJS.Timeout> = new Map();

    private readonly pendingRouteGroups: Map<string, {
        // eslint-disable-next-line jsdoc/require-jsdoc
        entries: { versions: SupportedVersionsOptions, innerHandler: SocketIOWebsocketHandler, body: BodyMetadata | undefined }[]
    }> = new Map();

    /**
     * The most a message of each event may weigh, in bytes: what the largest body among its versions
     * allows, within `maxMessageSize`. An event not in here, and a message without one, may weigh
     * `maxMessageSize`.
     */
    private readonly maxBytesByEvent: Map<string, number> = new Map();
    private maxMessageBytes: number = 0;

    private get versioningService(): VersioningServiceInterface {
        return inject(ZIBRI_DI_TOKENS.VERSIONING_SERVICE);
    }

    private get tenantService(): TenantServiceInterface {
        return inject(ZIBRI_DI_TOKENS.TENANT_SERVICE);
    }

    private get membershipService(): MembershipServiceInterface {
        return inject(ZIBRI_DI_TOKENS.MEMBERSHIP_SERVICE);
    }

    constructor(
        @Inject(ZIBRI_DI_TOKENS.LOGGER)
        private readonly logger: LoggerInterface,
        @Inject(ZIBRI_DI_TOKENS.AUTH_SERVICE)
        private readonly authService: AuthServiceInterface,
        @Inject(ZIBRI_DI_TOKENS.VALIDATION_SERVICE)
        private readonly validationService: ValidationServiceInterface
    ) {}

    // read when used rather than injected, because only an application with websockets provides the
    // input they are built from, and this is built in every application
    private get options(): WebsocketOptions {
        const options: WebsocketOptions | undefined = inject(ZIBRI_DI_TOKENS.WEBSOCKET_OPTIONS);
        if (options == undefined) {
            throw new InternalError([
                'An application with websockets has to provide ZIBRI_DI_TOKENS.WEBSOCKET_OPTIONS_INPUT,',
                'with how long its messages are kept to be replayed (messageRetentionInMs).'
            ]);
        }
        return options;
    }

    // the two below are read when used rather than injected, so that an application without the
    // entities is told which ones to declare by onAppInit, instead of failing on a repository token
    // while this is built
    private get channelRepository(): Repository<WebsocketChannel> {
        return inject(repositoryTokenFor(WebsocketChannel));
    }
    private get messageRepository(): Repository<WebsocketMessage, CreateWebsocketMessageData> {
        return inject(repositoryTokenFor(WebsocketMessage));
    }

    /**
     * Builds the socket.io adapter from the configured data source, if one was named.
     * @param options - The websocket options.
     * @returns The adapter, or undefined to keep broadcasts inside this instance.
     * @throws When the named data source cannot carry messages between instances.
     */
    private resolveAdapter(options: WebsocketOptions): ServerOptions['adapter'] | undefined {
        if (!options.adapterDataSource) {
            return undefined;
        }

        const dataSource: DataSourceInterface = inject(options.adapterDataSource);
        if (!isPubSubDataSource(dataSource)) {
            throw new InternalError([
                `The data source "${options.adapterDataSource.name}" was configured as the websocket adapter,`,
                'but it cannot carry messages between instances.',
                'Use one that implements PubSubDataSourceInterface, eg. a ValKeyDataSource.'
            ]);
        }
        if (dataSource.maxMessageBytes != undefined) {
            throw new InternalError([
                `The data source "${options.adapterDataSource.name}" was configured as the websocket adapter,`,
                `but it carries messages of at most ${dataSource.maxMessageBytes} bytes, which a broadcast can exceed.`,
                'Use one that carries messages of any size, eg. a ValKeyDataSource.'
            ]);
        }

        const logger: LoggerInterface = this.logger;

        // here rather than inside the factory below, so socket.io-adapter is resolved while the
        // application starts. socket.io asks for an adapter per namespace, and the first namespace
        // is created with the server - but a deployment that named an adapter data source has
        // already declared it wants this, and that declaration is read now.
        const adapterClass: DataSourceWebsocketAdapterConstructor = dataSourceWebsocketAdapterClass();

        // deliberately not an arrow function: socket.io types this as a plain factory but calls it
        // with `new`, and an arrow function has no construct slot. Calling `new` on a normal
        // function that returns an object yields that object, which is what every socket.io adapter
        // factory relies on.
        return function createAdapter(nsp: Namespace): DataSourceWebsocketAdapter {
            return new adapterClass(nsp, dataSource, logger);
        };
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async onAppInit(app: ZibriApplication): Promise<void> {
        // before the check below, and deliberately: an empty list is exactly the case a controller
        // can be orphaned in - decorated, and then never passed to the application. Skipping this
        // when there is nothing to serve would make forgetting every controller the one mistake
        // that boots cleanly.
        this.validateNoOrphanedControllers(app.options.websocketControllers);

        // an application that declares no websockets at all does not get a server, which is what
        // makes socket.io an optional peer dependency rather than one every application carries. It
        // is read here, at startup, so a deployment that declared them without installing socket.io
        // fails on the way up rather than on the first connection.
        //
        // A websocket controller is one declaration and an adapter data source is the other: naming
        // one says this deployment carries broadcasts between its instances, which is a thing only
        // an application with a websocket server has any use for. A server that never handles an
        // inbound event is a real shape - push only notifications are exactly that - and on one
        // instance it declares neither, so it says so with `startServer`.
        //
        // The input rather than the options: the options are built from it, and fail for an
        // application that has websockets and did not say how long its messages are kept
        const input: WebsocketOptionsInput | undefined = inject(ZIBRI_DI_TOKENS.WEBSOCKET_OPTIONS_INPUT);
        const declaresWebsockets: boolean = app.options.websocketControllers.length > 0
            || input?.adapterDataSource != undefined
            || input?.startServer === 'always';
        if (!declaresWebsockets) {
            this.logger.info('starts no socket.io server: nothing declares websockets');
            return;
        }
        // read once now, so that an application that has to provide them and did not fails on the
        // way up rather than on its first connection
        const options: WebsocketOptions = this.options;

        // only asked for when there is a server - channels and messages are read and written by
        // nothing else, and every send reads the server before either table
        validateEntitiesRegistered(WebsocketService.name, app, WebsocketChannel, WebsocketMessage, WebsocketMessageSequence);
        await WebsocketReplayUtilities.initSequence();
        if (!app.options.cronJobs.includes(WebsocketMessageCleanupCronJob)) {
            app.options.cronJobs.push(WebsocketMessageCleanupCronJob);
        }

        this.maxMessageBytes = fileSizeToBytes(options.maxMessageSize).toNumber();
        // eslint-disable-next-line typescript/typedef
        const resolveMaxBytes = (event: string | undefined): number => this.resolveMaxMessageBytes(event);
        // eslint-disable-next-line typescript/typedef
        const onRefused = (refusal: WebsocketMessageRefusal): void => this.logger.debug(
            `closed a websocket connection for a message of ${refusal.bytes} bytes for "${refusal.event ?? ''}",`
            + ` at most ${refusal.maxBytes} are accepted`
        );

        this.socketServer = new (optionalPeer<typeof import('socket.io')>('socket.io', 'Websockets').Server)(app.server, {
            // no connection state recovery: a reconnecting client is sent what it missed from the
            // stored messages, on any instance and through every check a connection goes through.
            // socket.io's recovery skipped those checks, worked only on the instance that held the
            // socket, and its client sent the id of the last message as `offset` - a string the
            // handshake refuses, which locked out every client it could not recover
            adapter: this.resolveAdapter(options),
            path: options.path,
            maxHttpBufferSize: this.maxMessageBytes,
            pingInterval: options.pingIntervalInMs,
            pingTimeout: options.pingTimeoutInMs,
            // the cors of the routes, which a page of another origin connects with, see resolveSocketIoCors
            cors: resolveSocketIoCors(app.options.security.cors),
            // ws's own server, reading each connection's frames before ws does: a message over what
            // its event allows closes the connection before its payload is read, as one over
            // maxHttpBufferSize does. The polling transport is read the same way, below
            wsEngine: messageSizeLimitingWebSocketServerClass(
                optionalPeer<typeof import('ws')>('ws', 'Websockets'),
                resolveMaxBytes,
                onRefused
            ),
            // a message is written once, by the encoder. The service used to turn it into json and
            // back first, only so socket.io's encoder would not throw on a bigint, which wrote every
            // message three times over. What clients send is read by socket.io's own decoder
            parser: {
                Encoder: JsonSocketIoEncoder,
                Decoder: optionalPeer<typeof import('socket.io-parser')>('socket.io-parser', 'Websockets').Decoder
            }
        });

        PollingMessageSizeGuard.install(app.server, options.path, this.socketServer.engine, resolveMaxBytes, onRefused);
        this.logger.info('starts socket.io server');

        this.logger.info(`registers ${app.options.websocketControllers.length} websocket controllers:`);
        for (const controller of app.options.websocketControllers) {
            const routes: WebsocketControllerRouteConfiguration[] = MetadataUtilities.getWebsocketControllerRoutes(controller);
            this.logger.info(`  - ${controller.name} (${routes.length} routes)`);
            this.registerController(controller);
        }

        const limits: HttpServerLimits = inject(ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS);
        for (const [event, group] of this.pendingRouteGroups.entries()) {
            this.websocketHandlers[event] = this.createDispatchHandler(group.entries);
            // the version a message is for is inside it, past where its size is read, so an event is
            // bounded by the largest body among its versions
            this.maxBytesByEvent.set(event, Math.max(...group.entries.map(entry => entry.body == undefined
                ? this.maxMessageBytes
                : Math.min(this.maxMessageBytes, resolveMaxBodySize(entry.body, limits.maxBodySizes).toNumber()))));
            this.logger.debug(`- mounting websocket event "${event}"`);
        }

        // eslint-disable-next-line typescript/no-misused-promises
        this.socketServer.use(async (socket, next) => {
            // everything in here has to stay inside the try. socket.io does not catch a rejection from
            // an async middleware, so anything escaping it never reaches next() and leaves the client
            // waiting out the connect timeout without an error.
            try {
                // no offset is a client with nothing to catch up on, the way socket.io documents
                // connecting. One that was sent is the seq of the last message the client saw, and
                // anything else is said at once rather than read as some other offset
                const offset: unknown = socket.handshake.auth['offset'];
                if (offset !== undefined && !(typeof offset === 'number' && Number.isInteger(offset) && offset >= 0)) {
                    next(new BadRequestError($ts`The offset needs to be a whole number of at least 0.`));
                    return;
                }
                if (!isHandshakeHeaders(socket.handshake.auth['headers'])) {
                    next(new BadRequestError($ts`The headers need to be an object of strings.`));
                    return;
                }
                const request: WebsocketRequest = this.resolveHandshakeRequest(socket);
                const context: WebsocketRequestContext = new WebsocketRequestContext(request, undefined, undefined, undefined);

                const currentUser: CurrentUser | undefined = await this.authService.resolveCurrentUser(
                    context,
                    this.authService.strategies,
                    false
                );
                if (!await this.options.isAllowedToConnect(currentUser)) {
                    // the hook refuses an identity rather than a credential, so which of the two this is
                    // depends on whether there was one. An anonymous caller can still become someone the
                    // hook admits; a resolved one cannot, and telling it 401 asks it to refresh forever.
                    next(
                        currentUser === undefined
                            ? new UnauthorizedError($ts`Not allowed to connect`)
                            : new ForbiddenError($ts`Not allowed to connect`)
                    );
                    return;
                }

                const version: Version = await context.get(ZIBRI_REQUEST_CONTEXT_TOKENS.CURRENT_VERSION);
                // eslint-disable-next-line typescript/no-unsafe-member-access
                socket.data.resolvedVersion = version;
                // eslint-disable-next-line typescript/no-unsafe-member-access
                socket.data.currentUser = currentUser;
                next();
            }
            catch (error) {
                // a rejected handshake is a normal outcome, so it is reported as it is. anything else is
                // this server's fault and only its message goes out, because the cause can hold internals.
                if (ErrorUtilities.isHttpError(error)) {
                    next(error);
                    return;
                }
                const internalError: InternalError = new InternalError('Could not establish the websocket connection', { cause: error });
                this.logger.error(internalError);
                next(internalError);
            }
        });
        // an async listener on an event emitter is not awaited by anyone, so it needs its own catch.
        // eslint-disable-next-line promise/prefer-await-to-then
        this.socketServer.on('connection', socket => void this.onConnect(socket).catch(
            // eslint-disable-next-line promise/prefer-await-to-callbacks
            error => this.logger.error(new InternalError('Could not handle a new websocket connection', { cause: error }))
        ));
        // what another instance tells it: the connections of these users that are held here are only
        // checked here
        this.socketServer.on(ENDED_LOGINS_EVENT, (userIds: unknown) => {
            if (!Array.isArray(userIds) || !userIds.every(id => typeof id === 'string')) {
                return;
            }
            // eslint-disable-next-line promise/prefer-await-to-then
            void this.closeEndedLoginsOf(userIds).catch(
                // eslint-disable-next-line promise/prefer-await-to-callbacks
                error => this.logger.error(new InternalError('Could not close the websocket connections of ended logins', { cause: error }))
            );
        });
        this.socketServer.on(ASK_FOR_ANSWERS_EVENT, (request: unknown) => {
            // eslint-disable-next-line promise/prefer-await-to-then
            void this.answerFor(request).catch(
                // eslint-disable-next-line promise/prefer-await-to-callbacks
                error => this.logger.error(new InternalError('Could not collect the answers another instance asked for', { cause: error }))
            );
        });
        this.socketServer.on(ANSWERS_EVENT, (reply: unknown) => this.receiveAnswers(reply));
    }

    /**
     * The most a message of an event may weigh, in bytes.
     * @param event - The event, or undefined for a message that carries none.
     * @returns What the event's body allows, within `maxMessageSize`, which a message without a bounded event may weigh.
     */
    private resolveMaxMessageBytes(event: string | undefined): number {
        return (event == undefined ? undefined : this.maxBytesByEvent.get(event)) ?? this.maxMessageBytes;
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    afterAppInit(): void {
        // what a connection follows - the logins it connected with, its user, the memberships of its
        // user - is written by auth, tenancy and the application alike, so it is followed where every
        // write passes rather than by each place that writes it. After init rather than on it, once the
        // user and membership services have found their entities
        if (this.socketServer == undefined) {
            return;
        }
        const registry: EntityWriteObserverRegistry = inject(EntityWriteObserverRegistry);
        const disconnect: (userIds: string[]) => Promise<void> = async userIds => await this.disconnectEndedLogins(userIds, undefined);
        const credentialEntities: Map<string, CredentialEntity> = new Map();
        for (const strategy of this.authService.strategies) {
            for (const entity of inject(strategy).credentialEntities) {
                credentialEntities.set(`${entity.entityClass.name}:${entity.endedBy}`, entity);
            }
        }
        for (const { entityClass, endedBy } of credentialEntities.values()) {
            registry.register(entityClass, new EndedLoginWriteObserver(endedBy, disconnect));
        }
        for (const entityClass of inject<UserServiceInterface>(ZIBRI_DI_TOKENS.USER_SERVICE).getUserEntityClasses()) {
            registry.register(entityClass, new DeactivatedUserWriteObserver(disconnect));
        }
        const membershipEntityClass: Newable<BaseMembership<string>> | undefined = this.membershipService.findMembershipEntityClass();
        if (membershipEntityClass != undefined) {
            registry.register(
                membershipEntityClass,
                new TenantRoomWriteObserver(membershipEntityClass, async memberships => await this.updateTenantRooms(memberships))
            );
        }
        const tenantEntityClass: Newable<BaseTenantDefinition> | undefined = this.tenantService.findTenantEntityClass?.();
        if (tenantEntityClass != undefined) {
            registry.register(tenantEntityClass, new TenantDeactivationWriteObserver(async (tenantId, deactivated) => await (deactivated
                ? this.handleTenantDeactivated(tenantId)
                : this.handleTenantReactivated(tenantId))));
        }
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async beforeAppShutdown(): Promise<void> {
        if (this.socketServer != undefined) {
            await this.socketServer.close();
        }
        // a check outliving its application would run against a container that is gone
        for (const check of this.expiryChecks.values()) {
            clearTimeout(check);
        }
        this.expiryChecks.clear();
    }

    private async onConnect(socket: Socket): Promise<void> {
        // eslint-disable-next-line typescript/no-unsafe-member-access
        const currentUser: CurrentUser | undefined = socket.data.currentUser as CurrentUser | undefined;
        // eslint-disable-next-line typescript/no-unsafe-member-access
        const resolvedVersion: Version = socket.data.resolvedVersion as Version;

        let connection: SocketIOWebsocketConnection | undefined = this.connections.get(socket.id);

        if (connection) {
            // checked at the handshake, so anything but a number is no offset at all
            const offset: unknown = socket.handshake.auth['offset'];
            connection.offset = typeof offset === 'number' ? offset : undefined;
            await this.scheduleExpiryCheck(connection);
            await this.recoverConnection(connection, currentUser);
            return;
        }

        connection = new SocketIOWebsocketConnection(socket, currentUser?.id, resolvedVersion, this.resolveHandshakeRequest(socket));
        this.connections.set(connection.id, connection);
        // in the user's room before anything else is awaited, because the room is where an ended
        // login looks for the user's connections: joined later, a logout in between would miss it
        if (currentUser) {
            await connection.join(userRoomOf(currentUser.id));
        }
        this.logger.debug('a user connected');

        connection.onDisconnect(() => this.onDisconnect(connection));
        await this.scheduleExpiryCheck(connection);

        connection.onAny(async (ev: string, ...args: unknown[]) => {
            this.logger.debug(`got an event "${ev}"`);

            // detect response handler if client supplied one
            const last: unknown = args[args.length - 1];
            const responseHandler: WebsocketResponseHandler | undefined = typeof last === 'function'
                ? (args.pop() as WebsocketResponseHandler)
                : undefined;

            if (ev === WebsocketEvent.DISCONNECT) {
                return; // do nothing;
            }
            const handler: SocketIOWebsocketHandler | undefined = this.websocketHandlers[ev];
            if (!handler) {
                const error: HttpError = new NotFoundError($ts`Could not find websocket event "${ev}"`);
                await this.send({
                    connection,
                    event: WebsocketEvent.RESPONSE,
                    message: {
                        ok: false,
                        error,
                        status: error.status,
                        senderUserId: undefined,
                        senderConnectionId: undefined
                    },
                    responseHandler,
                    expectResponse: true,
                    persist: false
                });
                return;
            }
            if (args.length > 1) {
                const error: HttpError = new BadRequestError($ts`Exactly one message needs to be sent.`);
                await this.send({
                    connection,
                    event: WebsocketEvent.RESPONSE,
                    message: {
                        ok: false,
                        error,
                        status: error.status,
                        senderUserId: undefined,
                        senderConnectionId: undefined
                    },
                    responseHandler,
                    expectResponse: true,
                    persist: false
                });
                return;
            }
            const req: unknown = args[0];
            try {
                await this.validationService.validateWebsocketRequest(req);
                await handler(connection, req as WebsocketRequest, responseHandler);
                return;
            }
            catch (error) {
                // the same record the http error handler writes, and a failure is persisted when it
                // is one: a client error is neither logged nor persisted, since the security relevant
                // ones are in the audit trail already
                const persist: boolean = ErrorUtilities.reportToLog(error, this.logger);

                await this.send({
                    connection,
                    event: WebsocketEvent.RESPONSE,
                    message: {
                        ok: false,
                        error: ErrorUtilities.toHttpError(error),
                        status: ErrorUtilities.toHttpError(error).status,
                        senderUserId: undefined,
                        senderConnectionId: undefined
                    },
                    responseHandler,
                    expectResponse: true,
                    persist
                });
                return;
            }
        });

        await this.recoverConnection(connection, currentUser);
    }

    /**
     * Resolves the request a connection is opened with: the headers and the query of its handshake, and the headers
     * that log it in and name its tenant from the `headers` of the `auth` of its handshake, where the handshake carries
     * none of its own.
     * @param socket - The socket, whose `auth` was checked at the handshake.
     * @returns The request.
     */
    private resolveHandshakeRequest(socket: Socket): WebsocketRequest {
        // a browser sends headers only with the requests of long polling, which an upgrade to a websocket goes without,
        // and the auth with every connection. Only these: a proxy in front of the application sets or removes headers of
        // a request, such as the certificate or the address of the client, which an auth payload would pass by
        const names: string[] = [KnownHeader.AUTHORIZATION, this.tenantService.getTenantHeader?.()].filter(name => name != undefined);
        const sent: unknown = socket.handshake.auth['headers'];
        const fromAuth: [string, string][] = isHandshakeHeaders(sent) && sent != undefined
            ? Object.entries(sent).map(([name, value]): [string, string] => [name.toLowerCase(), value])
                .filter(([name]) => names.includes(name) && socket.handshake.headers[name] == undefined)
            : [];
        return {
            headers: { ...Object.fromEntries(fromAuth), ...socket.handshake.headers as Partial<Record<KnownHeader, string | undefined>> },
            body: undefined,
            query: socket.handshake.query,
            params: {}
        };
    }

    /**
     * Puts a connection back into the rooms of the channels its user already belongs to.
     *
     * Membership is stored on the channel, but delivery goes through a socket.io room - and a room
     * only exists on the instance holding the socket. Socket.io restores rooms itself as part of a
     * connection state recovery, which cannot span instances, so without this a user reconnecting
     * anywhere else stays a member in the data source while belonging to no room: the messages they
     * missed get replayed below, and every message after that passes them by.
     *
     * Done before the replay rather than after. A message published in between then arrives live and
     * is replayed as well, which a client can drop because it tracks the sequence number it last
     * saw - the other order loses that message entirely, which it cannot do anything about.
     *
     * Joining a room twice is a no-op, so a channel the connection is already in costs nothing.
     * @param connection - The connection that has just been established.
     * @param channels - The channels its user is a member of.
     */
    private async rejoinChannels(connection: SocketIOWebsocketConnection, channels: WebsocketChannel[]): Promise<void> {
        await connection.join(channels.map(channelRoomOf));
    }

    /**
     * Resolves the tenants a user's connections receive the messages of: those of their active memberships, but
     * the deactivated tenants.
     * @param userId - The user.
     * @returns The ids of the tenants.
     */
    private async resolveReachableTenantIds(userId: string): Promise<string[]> {
        const tenantIds: string[] = (await this.membershipService.findActiveMemberships(userId)).map(m => m.tenantId);
        const deactivated: boolean[] = await Promise.all(
            tenantIds.map(async tenantId => await this.tenantService.resolveIsDeactivated?.(tenantId) ?? false)
        );
        return tenantIds.filter((_, index) => deactivated[index] !== true);
    }

    private async recoverConnection(connection: SocketIOWebsocketConnection, currentUser: CurrentUser | undefined): Promise<void> {
        // the tenants whose messages this connection receives: those of no tenant, and those of each
        // tenant its user is a member of. A connection names no tenant of its own, and its messages
        // each name theirs, so this is the one thing that limits what reaches it
        const tenantIds: string[] = currentUser == undefined
            ? []
            : await this.resolveReachableTenantIds(currentUser.id);
        const reachable: WhereFilter<WebsocketMessage>['tenantId'] = { oneOf: [...tenantIds, null] };

        let channelsOfUser: WebsocketChannel[] = [];
        if (currentUser) {
            await connection.join(tenantIds.map(tenantRoomOf));

            channelsOfUser = await this.channelRepository.findAll({
                where: { userIds: { includes: [currentUser.id] }, tenantId: reachable },
                acrossTenants: true
            });

            await this.rejoinChannels(connection, channelsOfUser);
        }

        // in its rooms whatever the offset, and only the replay depends on it: a client that sent none
        // has nothing to catch up on, like one connecting for the first time
        await WebsocketReplayUtilities.replay(this, connection, currentUser, channelsOfUser, reachable, this.options.maxReplayedMessages);
    }

    private onDisconnect(connection: SocketIOWebsocketConnection): void {
        this.logger.debug('a user disconnected');
        this.abandonMessagesOf(connection);
        clearTimeout(this.expiryChecks.get(connection.id));
        this.expiryChecks.delete(connection.id);
        if (!this.connections.delete(connection.id)) {
            this.logger.warn(`Could not find connection to disconnect with id "${connection.id}"`);
        }
    }

    /**
     * Tells everything still being handled for a client that the client has gone.
     *
     * The one thing a websocket has that a http request does not: nothing else will ever notice.
     * A http handler whose caller hung up at least has a response that fails to write, while a
     * message handler would go on working for a socket that is already closed - and an event with
     * no deadline of its own would do so for as long as it takes.
     * @param connection - The connection that closed.
     */
    private abandonMessagesOf(connection: SocketIOWebsocketConnection): void {
        for (const context of this.inFlight) {
            if (context.connection?.id !== connection.id) {
                continue;
            }
            context.clientGone = true;
            context.abandon(new InternalError('The client disconnected while this message was still being handled.'));
        }
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    registerController(controllerClass: Newable<unknown>): void {
        const controllerData: WebsocketControllerData | undefined = MetadataUtilities.getWebsocketControllerData(controllerClass);
        const currentLatest: SemVerVersion | undefined = GlobalRegistry.getAppData('version');
        assert(currentLatest);
        if (controllerData == undefined) {
            // eslint-disable-next-line stylistic/max-len
            throw new Error(`Could not find websocket controller data on class ${controllerClass.name}. Did you forget to decorate it with @WebsocketController?`);
        }
        const routes: WebsocketControllerRouteConfiguration[] = MetadataUtilities.getWebsocketControllerRoutes(controllerClass);

        for (const route of routes) {
            const fullEvent: string = `${controllerData.eventPrefix}${route.event}`;
            const versions: SupportedVersionsOptions = route.versions ?? controllerData.versions;

            const overlappingRoute: RouteWithVersionData | undefined = this.allEventRoutes.find(
                r => r.key === fullEvent && this.versioningService.hasOverlappingVersions(r.versions, versions, currentLatest)
            );
            if (overlappingRoute) {
                this.versioningService.validateNoOverlap(
                    `The websocket event "${fullEvent}"`,
                    overlappingRoute.versions,
                    versions,
                    currentLatest,
                    'has been defined more than once.'
                );
            }

            this.allEventRoutes.push({ key: fullEvent, versions });

            const innerHandler: SocketIOWebsocketHandler = this.controllerRouteToWebsocketHandler(
                controllerClass,
                route,
                // an event that says nothing takes what its controller says, exactly as it does for
                // the versions it supports. `??` rather than a truthiness check, because an event
                // declaring `'none'` has said something
                route.timeoutInMs ?? controllerData.timeoutInMs
            );
            const body: BodyMetadata | undefined = MetadataUtilities.getRouteBody(controllerClass, route.controllerMethod);
            // eslint-disable-next-line typescript/typedef
            const existing = this.pendingRouteGroups.get(fullEvent);
            if (existing) {
                existing.entries.push({ versions, innerHandler, body });
            }
            else {
                this.pendingRouteGroups.set(fullEvent, { entries: [{ versions, innerHandler, body }] });
            }
            this.logger.debug(`- registering websocket event "${fullEvent}"`);
        }
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async send<B extends boolean = true>(
        data: WebsocketSendData<SocketIOWebsocketConnection, B>
    ): Promise<B extends false ? void : WebsocketRequestWithConnection<SocketIOWebsocketConnection>> {
        data.expectResponse ??= true as B;

        const message: SentWebsocketMessage = await this.createWebsocketMessage(
            data.persist ?? true,
            data.message.ok
                ? {
                    status: HttpStatus.OK,
                    event: data.event,
                    recipientType: WebsocketRecipientType.USER,
                    recipientId: data.connection.userId,
                    error: undefined,
                    ...data.message
                }
                : {
                    event: data.event,
                    recipientType: WebsocketRecipientType.USER,
                    recipientId: data.connection.userId,
                    data: undefined,
                    ...data.message
                }
        );

        if (data.responseHandler) {
            await data.responseHandler(message);
            return undefined as B extends false ? void : WebsocketRequestWithConnection<SocketIOWebsocketConnection>;
        }

        if (data.expectResponse) {
            const res: WebsocketRequestWithConnection<SocketIOWebsocketConnection> = await this.emitWithAckTo(
                data.connection,
                data.event,
                message
            );
            return res as B extends false ? void : WebsocketRequestWithConnection<SocketIOWebsocketConnection>;
        }

        data.connection.emit(data.event, message);
        return undefined as B extends false ? void : WebsocketRequestWithConnection<SocketIOWebsocketConnection>;
    }

    /**
     * Emits a message to one connection and waits for its answer.
     * @param connection - Who to emit to.
     * @param event - The event to emit.
     * @param message - The message to send.
     * @returns What the connection answered.
     */
    private async emitWithAckTo(
        connection: SocketIOWebsocketConnection,
        event: LooseWebsocketEvent,
        message: SentWebsocketMessage
    ): Promise<WebsocketRequestWithConnection<SocketIOWebsocketConnection>> {
        return {
            request: await connection.emitWithAck(event, message, this.options.timeoutInMs),
            connection
        };
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async sendToChannel<B extends boolean>(
        data: WebsocketSendToChannelData<B>
    ): Promise<B extends false ? void : WebsocketAnswer[]> {
        data.expectResponse ??= false as B;
        // read first, so an application without websockets is told that, rather than being told
        // about the tables it only needs when it has them
        const server: Server = this.server;
        const channel: WebsocketChannel = await this.channelRepository.findById(data.channelId);

        const message: SentWebsocketMessage = await this.createWebsocketMessage(
            data.persist ?? true,
            data.message.ok
                ? {
                    event: data.event,
                    recipientType: WebsocketRecipientType.CHANNEL,
                    recipientId: data.channelId,
                    status: HttpStatus.OK,
                    error: undefined,
                    ...data.message
                }
                : {
                    event: data.event,
                    recipientType: WebsocketRecipientType.CHANNEL,
                    recipientId: data.channelId,
                    data: undefined,
                    ...data.message
                }
        );

        if (data.responseHandler) {
            await data.responseHandler(message);
            return undefined as B extends false ? void : WebsocketAnswer[];
        }

        if (!data.expectResponse) {
            server.to(channelRoomOf(channel)).emit(data.event, message);
            return undefined as B extends false ? void : WebsocketAnswer[];
        }

        const answers: WebsocketAnswer[] = await this.collectAnswers(channelRoomOf(channel), data.event, message);
        return answers as B extends false ? void : WebsocketAnswer[];
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async sendToAll<B extends boolean>(
        data: WebsocketSendToAllData<B>
    ): Promise<B extends false ? void : WebsocketAnswer[]> {
        data.expectResponse ??= false as B;
        // for the same reason as in sendToChannel
        const server: Server = this.server;
        const message: SentWebsocketMessage = await this.createWebsocketMessage(
            data.persist ?? true,
            data.message.ok
                ? {
                    event: data.event,
                    recipientType: WebsocketRecipientType.ALL,
                    recipientId: undefined,
                    status: HttpStatus.OK,
                    error: undefined,
                    ...data.message
                }
                : {
                    event: data.event,
                    recipientType: WebsocketRecipientType.ALL,
                    recipientId: undefined,
                    data: undefined,
                    ...data.message
                }
        );

        if (data.responseHandler) {
            await data.responseHandler(message);
            return undefined as B extends false ? void : WebsocketAnswer[];
        }

        // inside a tenant, everyone means the connections of its members - the users who could read
        // what the message is about
        const tenantId: string | undefined = this.tenantService.getActiveTenantId();
        if (!data.expectResponse) {
            (tenantId == undefined ? server : server.to(tenantRoomOf(tenantId))).emit(data.event, message);
            return undefined as B extends false ? void : WebsocketAnswer[];
        }

        const answers: WebsocketAnswer[] = await this.collectAnswers(
            tenantId == undefined ? undefined : tenantRoomOf(tenantId),
            data.event,
            message
        );
        return answers as B extends false ? void : WebsocketAnswer[];
    }

    /**
     * Sends a message to the connections in a room, on every instance, and waits for each to answer.
     * @param room - The room, every connection when undefined.
     * @param event - The event to send the message as.
     * @param message - The message.
     * @returns What each connection answered.
     */
    private async collectAnswers(
        room: string | undefined,
        event: LooseWebsocketEvent,
        message: SentWebsocketMessage
    ): Promise<WebsocketAnswer[]> {
        // a server of one instance has nobody to ask, and its adapter refuses to try
        if (this.options.adapterDataSource == undefined) {
            return await this.collectLocalAnswers(room, event, message);
        }
        const [own, others] = await Promise.all([
            this.collectLocalAnswers(room, event, message),
            this.askOtherInstances(room, event, message)
        ]);
        return [...own, ...others];
    }

    /**
     * Sends a message to the connections in a room held by this instance, and waits for each to answer.
     * @param room - The room, every connection of this instance when undefined.
     * @param event - The event to send the message as.
     * @param message - The message.
     * @returns What each connection answered.
     */
    private async collectLocalAnswers(
        room: string | undefined,
        event: LooseWebsocketEvent,
        message: SentWebsocketMessage
    ): Promise<WebsocketAnswer[]> {
        const recipients: SocketIOWebsocketConnection[] = room == undefined
            ? [...this.connections.values()]
            : this.findLocalConnectionsIn(room);
        return await Promise.all(recipients.map(async c => await this.resolveAnswer(c, event, message)));
    }

    /**
     * Sends a message to one connection and waits for its answer.
     * @param connection - The connection.
     * @param event - The event to send the message as.
     * @param message - The message.
     * @returns What it answered, or why it did not.
     */
    private async resolveAnswer(
        connection: SocketIOWebsocketConnection,
        event: LooseWebsocketEvent,
        message: SentWebsocketMessage
    ): Promise<WebsocketAnswer> {
        try {
            const request: WebsocketRequest = await connection.emitWithAck(event, message, this.options.timeoutInMs);
            return { request, connectionId: connection.id, userId: connection.userId };
        }
        catch (error) {
            // as a LoggedError, which is json: an answer collected on another instance is sent here as
            // json, and an Error is written as {}
            const failure: Error = error instanceof Error ? error : new Error(String(error));
            return {
                request: { body: { error: errorToLoggedError(failure) }, headers: {}, params: {}, query: {} },
                connectionId: connection.id,
                userId: connection.userId
            };
        }
    }

    /**
     * Asks the other instances for what the connections in a room they hold answer to a message.
     *
     * Waits until every instance this one knows of has sent its answers, or until a connection could
     * have answered and the answers come back. An instance that stopped since its last heartbeat
     * is still counted, so past that its answers are given up on.
     * @param room - The room, every connection when undefined.
     * @param event - The event to send the message as.
     * @param message - The message.
     * @returns What their connections answered.
     */
    private async askOtherInstances(
        room: string | undefined,
        event: LooseWebsocketEvent,
        message: SentWebsocketMessage
    ): Promise<WebsocketAnswer[]> {
        const server: Server = this.server;
        const otherInstances: number = await server.of('/').adapter.serverCount() - 1;
        if (otherInstances <= 0) {
            return [];
        }
        const request: AnswersRequest = { requestId: UUIDUtilities.generate(), room, event, message };
        return await new Promise(resolve => {
            const pending: PendingAnswers = { answers: [], missingInstances: otherInstances, finish: () => undefined };
            const deadline: NodeJS.Timeout = setTimeout(() => {
                this.logger.warn(
                    `${pending.missingInstances} of ${otherInstances} other instances did not send the answers`
                    + ' of their websocket connections in time, which are left out'
                );
                pending.finish();
            }, this.options.timeoutInMs + ANSWERS_TRAVEL_IN_MS);
            pending.finish = () => {
                clearTimeout(deadline);
                this.pendingAnswers.delete(request.requestId);
                resolve(pending.answers);
            };
            this.pendingAnswers.set(request.requestId, pending);
            server.serverSideEmit(ASK_FOR_ANSWERS_EVENT, request);
        });
    }

    /**
     * Collects what the connections of this instance answer, for another instance that asked.
     * @param request - What the other instance asked.
     */
    private async answerFor(request: unknown): Promise<void> {
        if (!isAnswersRequest(request)) {
            return;
        }
        const reply: AnswersReply = {
            requestId: request.requestId,
            answers: await this.collectLocalAnswers(request.room, request.event, request.message)
        };
        this.server.serverSideEmit(ANSWERS_EVENT, reply);
    }

    /**
     * Takes the answers another instance sent, if this instance is waiting for them.
     * @param reply - What the other instance sent.
     */
    private receiveAnswers(reply: unknown): void {
        if (!isAnswersReply(reply)) {
            return;
        }
        // every instance hears every reply: one this instance did not ask for, or no longer waits
        // for, belongs to nobody here
        const pending: PendingAnswers | undefined = this.pendingAnswers.get(reply.requestId);
        if (pending == undefined) {
            return;
        }
        pending.answers.push(...reply.answers);
        pending.missingInstances--;
        if (pending.missingInstances <= 0) {
            pending.finish();
        }
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    disconnect(connection: SocketIOWebsocketConnection, close: boolean = true): void {
        connection.disconnect(close);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async joinChannel(connection: SocketIOWebsocketConnection, channelId: string): Promise<void> {
        const channel: WebsocketChannel = await this.channelRepository.findById(channelId);
        if (connection.isIn(channelRoomOf(channel))) {
            this.logger.warn(`The connection with id ${connection.id} has already joined the channel ${channel.name}.`);
            return;
        }

        if (connection.userId && !channel.userIds.includes(connection.userId)) {
            channel.userIds.push(connection.userId);
            // across tenants, so that a channel every tenant shares is joined from inside one. The
            // channel was found by the read above, as the active tenant, so this reaches no other
            await this.channelRepository.updateById(channel.id, { userIds: channel.userIds }, { acrossTenants: true });
        }
        await connection.join(channelRoomOf(channel));
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async leaveChannel(connection: SocketIOWebsocketConnection, channelId: string): Promise<void> {
        const channel: WebsocketChannel = await this.channelRepository.findById(channelId);
        if (connection.userId && channel.userIds.includes(connection.userId)) {
            channel.userIds.splice(channel.userIds.indexOf(connection.userId), 1);
            // across tenants, for the reason joinChannel gives
            await this.channelRepository.updateById(channel.id, { userIds: channel.userIds }, { acrossTenants: true });
        }
        await connection.leave(channelRoomOf(channel));
    }

    /**
     * Brings which tenants' messages the connections of users receive in line with their memberships
     * as they are stored, on every instance.
     * @param memberships - The users and the tenants whose memberships of theirs were written.
     */
    private async updateTenantRooms(memberships: ChangedMembership[]): Promise<void> {
        const server: Server = this.server;
        await Promise.all(memberships.map(async ({ userId, tenantId }) => {
            // what is stored now rather than what the write did, so that a membership deleted while
            // another one of the user in that tenant remains keeps the connection where it is
            const isMember: boolean = await this.membershipService.findActiveMembership(userId, tenantId) != undefined;
            // through the room of the user, which reaches their connections on every instance
            const connections: ReturnType<Server['in']> = server.in(userRoomOf(userId));
            if (isMember) {
                // the tenant's channels the user is in, as a reconnect would join them
                const ofUser: WebsocketChannel[] = await this.channelRepository.findAll({
                    where: { tenantId, userIds: { includes: [userId] } },
                    acrossTenants: true
                });
                connections.socketsJoin([tenantRoomOf(tenantId), ...ofUser.map(channelRoomOf)]);
                return;
            }
            // every channel of the tenant, whichever the connection joined. The user stays in their
            // userIds, so the channels are theirs again once they are a member again
            const ofTenant: WebsocketChannel[] = await this.channelRepository.findAll({ where: { tenantId }, acrossTenants: true });
            connections.socketsLeave([tenantRoomOf(tenantId), ...ofTenant.map(channelRoomOf)]);
        }));
    }

    /**
     * Tells the connections in a tenant that it was deactivated with `ws:tenant-deactivated`, and has them leave it
     * and its channels, on every instance.
     * @param tenantId - The tenant.
     */
    private async handleTenantDeactivated(tenantId: string): Promise<void> {
        const server: Server | undefined = this.socketServer;
        if (server == undefined) {
            return;
        }
        const room: string = tenantRoomOf(tenantId);
        const data: WebsocketTenantDeactivated = { tenantId };
        // told while they are still in it, and nothing to replay, since nothing of the tenant reaches them afterwards
        server.to(room).emit(
            WebsocketEvent.TENANT_DEACTIVATED,
            { ok: true, status: HttpStatus.OK, data, senderUserId: undefined, senderConnectionId: undefined }
        );
        // the connections stay, as they serve the other tenants of their users. Through the room, which reaches
        // them on every instance
        const ofTenant: WebsocketChannel[] = await this.channelRepository.findAll({ where: { tenantId }, acrossTenants: true });
        server.in(room).socketsLeave([room, ...ofTenant.map(channelRoomOf)]);
    }

    /**
     * Has the connections of the active members of a tenant that was reactivated join it and their channels in it
     * again, on every instance.
     * @param tenantId - The tenant.
     */
    private async handleTenantReactivated(tenantId: string): Promise<void> {
        if (this.socketServer == undefined) {
            return;
        }
        const userIds: string[] = await this.membershipService.findActiveMemberIds?.(tenantId) ?? [];
        await this.updateTenantRooms(userIds.map(userId => ({ userId, tenantId })));
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    async disconnectEndedLogins(userIds: string[], transaction: RepositoryTransaction | undefined): Promise<void> {
        const server: Server | undefined = this.socketServer;
        if (server == undefined || !userIds.length) {
            return;
        }
        const handle: () => Promise<void> = async () => {
            // a server of one instance has nobody to tell, and its adapter refuses to try
            if (this.options.adapterDataSource != undefined) {
                server.serverSideEmit(ENDED_LOGINS_EVENT, userIds);
            }
            await this.closeEndedLoginsOf(userIds);
        };
        // once committed: until then the logins have not ended, and a rollback means they never did
        if (transaction == undefined) {
            await handle();
            return;
        }
        transaction.afterCommit(handle);
    }

    /**
     * Closes the connections held by this instance of the given users whose login has ended.
     * @param userIds - The users.
     */
    private async closeEndedLoginsOf(userIds: string[]): Promise<void> {
        const ofUsers: SocketIOWebsocketConnection[] = [...new Set(userIds)].flatMap(id => this.findConnectionsByUserId(id));
        await Promise.all(ofUsers.map(async c => await this.closeIfLoginEnded(c)));
    }

    /**
     * Closes a connection whose credential no longer resolves to its user.
     *
     * Asked of the credential it connected with, the way a request carrying it would be: so a logout
     * ends the socket of the login that logged out and leaves the user's other logins connected, and a
     * credential that keeps working over http until it expires keeps its socket as long.
     * @param connection - The connection.
     */
    private async closeIfLoginEnded(connection: SocketIOWebsocketConnection): Promise<void> {
        const context: WebsocketRequestContext = new WebsocketRequestContext(connection.handshakeRequest, undefined, undefined, undefined);
        const user: CurrentUser | undefined = await this.authService.resolveCurrentUser(context, this.authService.strategies, false);
        if (user != undefined && user.id === connection.userId) {
            await this.scheduleExpiryCheck(connection);
            return;
        }
        this.disconnect(connection, true);
    }

    /**
     * Checks a connection's credential again when it expires.
     * @param connection - The connection.
     */
    private async scheduleExpiryCheck(connection: SocketIOWebsocketConnection): Promise<void> {
        clearTimeout(this.expiryChecks.get(connection.id));
        this.expiryChecks.delete(connection.id);
        if (connection.userId == undefined) {
            return;
        }
        const context: WebsocketRequestContext = new WebsocketRequestContext(connection.handshakeRequest, undefined, undefined, undefined);
        const expiresAt: Date | undefined = await this.authService.resolveCredentialExpiry(context);
        // a connection that disconnected while its expiry was read had its checks cleared already: one set now would run
        // for a connection that is gone, and after its application has shut down
        if (this.connections.get(connection.id) !== connection) {
            return;
        }
        // a credential still accepted past the expiry it names would be checked again at once, forever
        if (expiresAt == undefined || expiresAt.getTime() <= Date.now()) {
            return;
        }
        // another check set while this one read, such as of a connection recovered meanwhile
        clearTimeout(this.expiryChecks.get(connection.id));
        const check: NodeJS.Timeout = setTimeout(
            // eslint-disable-next-line promise/prefer-await-to-then
            () => void this.closeIfLoginEnded(connection).catch(
                // eslint-disable-next-line promise/prefer-await-to-callbacks
                error => this.logger.error(new InternalError('Could not check the credential of a websocket connection', { cause: error }))
            ),
            Math.min(Math.max(expiresAt.getTime() - Date.now(), 0), MAX_TIMER_DELAY_IN_MS)
        );
        // a pending check is no reason to keep the process alive
        check.unref();
        this.expiryChecks.set(connection.id, check);
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    getConnections(): SocketIOWebsocketConnection[] {
        return [...this.connections.values()];
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    getPath(): Route {
        return this.options.path;
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    findConnectionById(id: string): SocketIOWebsocketConnection {
        const foundConnection: SocketIOWebsocketConnection | undefined = this.connections.get(id);
        if (!foundConnection) {
            throw new NotFoundError($ts`Could not find connection with id "${id}".`);
        }
        return foundConnection;
    }

    // eslint-disable-next-line jsdoc/require-jsdoc
    findConnectionsByUserId(userId: string): SocketIOWebsocketConnection[] {
        return this.findLocalConnectionsIn(userRoomOf(userId));
    }

    /**
     * Finds the connections in a room that this instance holds.
     * @param room - The room.
     * @returns The connections.
     */
    private findLocalConnectionsIn(room: string): SocketIOWebsocketConnection[] {
        // socket.io's own index of the rooms of this instance, so only the room's sockets are looked at
        const socketIds: Set<string> = this.socketServer?.sockets.adapter.rooms.get(room) ?? new Set();
        return [...socketIds].map(id => this.connections.get(id)).filter(c => c != undefined);
    }

    private createDispatchHandler(
        // eslint-disable-next-line jsdoc/require-jsdoc
        entries: { versions: SupportedVersionsOptions, innerHandler: SocketIOWebsocketHandler }[]
    ): SocketIOWebsocketHandler {
        return async (connection, req, responseHandler) => {
            try {
                // eslint-disable-next-line typescript/typedef
                const match = entries.find(e => this.versioningService.matchesVersion(e.versions, connection.resolvedVersion));
                if (!match) {
                    const error: NotFoundError = new NotFoundError(
                        $ts`Could not find handler for websocket event for version "${connection.resolvedVersion.value}"`
                    );
                    await this.send({
                        connection,
                        event: WebsocketEvent.RESPONSE,
                        message: { ok: false, error, status: error.status, senderUserId: undefined, senderConnectionId: undefined },
                        responseHandler,
                        expectResponse: true,
                        persist: false
                    });
                    return;
                }
                await match.innerHandler(connection, req, responseHandler);
            }
            catch (error) {
                const err: HttpError = ErrorUtilities.toHttpError(error);
                await this.send({
                    connection,
                    event: WebsocketEvent.RESPONSE,
                    message: { ok: false, error: err, status: err.status, senderUserId: undefined, senderConnectionId: undefined },
                    responseHandler,
                    expectResponse: true,
                    persist: false
                });
            }
        };
    }

    private async createWebsocketMessage(
        persist: boolean,
        messageData: CreateWebsocketMessageData | WebsocketMessage
    ): Promise<SentWebsocketMessage> {
        if ('id' in messageData) {
            return messageData;
        }
        return persist
            ? await this.messageRepository.create(messageData)
            // without a seq, as it is not sent again: a client that took one for the seq it reached reconnected with
            // an offset before every message that is kept, and was sent all of them again
            : {
                ...messageData,
                id: UUIDUtilities.generate(),
                createdAt: new Date(),
                ok: messageData.status < 400
            };
    }

    private controllerRouteToWebsocketHandler(
        controllerClass: Newable<unknown>,
        route: WebsocketControllerRouteConfiguration,
        timeoutInMs: HandlerTimeout | undefined
    ): SocketIOWebsocketHandler {
        // resolved here rather than on every message, for the reasons the http router states where it
        // does the same
        const routeData: RouteRegistryData = RouteRegistry.register(controllerClass, route.controllerMethod);

        if (
            routeData.params.body?.type != undefined
            && !MimeTypeUtilities.isJson(routeData.params.body.type)
            && routeData.params.body.type !== MimeType.XML
        ) {
            throw new InternalError([
                `The websocket request body on ${controllerClass.name}.${route.controllerMethod}`,
                ` has been defined as type ${routeData.params.body.type}.\n`,
                'This is not supported for websockets'
            ].join(' '));
        }

        const handler: SocketIOWebsocketHandler = async (
            connection: SocketIOWebsocketConnection,
            req: WebsocketRequest,
            ack: WebsocketResponseHandler | undefined
        ) => {
            const context: WebsocketRequestContext = new WebsocketRequestContext(req, connection, controllerClass, route.controllerMethod);
            // held for as long as the message is, so a client that hangs up can be told about
            // everything still running for it. Removed in the `finally` below rather than on the
            // way out of the handler, since a failed message has to let go of its place too
            this.inFlight.add(context);
            await AlsUtilities.runWithWebsocketRequestContext(context, async () => await TracingUtilities.trace(
                `${controllerClass.name}.${route.controllerMethod}`,
                {
                    kind: TraceSpanKind.SERVER,
                    // a trace per message rather than per connection: a socket that stays open for
                    // an hour would otherwise be one trace holding everything anybody said on it
                    root: true,
                    attributes: { 'code.function': route.controllerMethod }
                },
                async span => {
                    try {
                        // per message rather than per connection, for the reason the trace is: every
                        // message is checked on its own, the membership in its tenant included
                        const named: string | undefined = await this.tenantService.resolveTenant(req);
                        validateRequestTenant(named);
                        // for the reason the router gives
                        const tenantId: string | undefined = named ?? await this.authService.resolveCredentialTenant(context);
                        const handle: () => Promise<void> = async () => {
                            await this.authService.checkAccess(controllerClass, route.controllerMethod, context);
                            const controller: unknown = inject(controllerClass);
                            const params: unknown[] = await RouteParamUtilities.resolveValues(
                                routeData.params,
                                // eslint-disable-next-line typescript/no-unsafe-member-access, typescript/no-explicit-any
                                ((controller as any)[route.controllerMethod] as Function).length,
                                context
                            );

                            const res: unknown = await RequestDeadlineUtilities.resolveWithinDeadline(
                                context,
                                timeoutInMs ?? this.options.handlerTimeoutInMs,
                                // eslint-disable-next-line typescript/no-unsafe-call, typescript/no-explicit-any, typescript/no-unsafe-member-access
                                async (): Promise<unknown> => await ((controller as any)[route.controllerMethod] as Function)(...params)
                            );
                            await this.send({
                                connection,
                                event: WebsocketEvent.RESPONSE,
                                expectResponse: true,
                                message: {
                                    ok: true,
                                    data: res,
                                    senderConnectionId: undefined,
                                    senderUserId: undefined
                                },
                                persist: false,
                                responseHandler: ack
                            });
                        };
                        await (tenantId == undefined ? handle() : this.tenantService.runAs(tenantId, handle));
                    }
                    catch (error) {
                        // there is nobody to answer and no socket to answer on. Unlike a failed
                        // http request, which still has a response to turn into a status, a message
                        // whose client has gone has nowhere for this to go
                        if (context.clientGone) {
                            return;
                        }
                        const err: HttpError = ErrorUtilities.toHttpError(error);
                        // recorded rather than rethrown, for the reason a cron tick records its
                        // own: this is where a failed message is answered, and a span that said
                        // nothing would make a handler that fails every time look like one that
                        // works
                        span.recordAttribute('http.response.status_code', err.status);
                        if (err.status >= 500) {
                            span.recordError(error);
                            span.end(TraceSpanStatus.ERROR);
                        }
                        await this.send({
                            connection,
                            event: WebsocketEvent.RESPONSE,
                            message: {
                                ok: false,
                                error: err,
                                status: err.status,
                                senderUserId: undefined,
                                senderConnectionId: undefined
                            },
                            responseHandler: ack,
                            expectResponse: true,
                            persist: ErrorUtilities.reportToLog(error, this.logger)
                        });
                        if (err.status === HttpStatus.UNAUTHORIZED) {
                            this.disconnect(connection, true);
                        }
                    }
                    finally {
                        this.inFlight.delete(context);
                    }
                }
            ));
        };
        return handler;
    }

    /**
     * The running socket.io server.
     *
     * There is none when the application declared no websockets, and sending to nobody is more
     * likely a mistake than an intention - so this says which, rather than being a `TypeError`
     * about reading a property of undefined.
     * @returns The server.
     * @throws When no websocket server was started.
     */
    private get server(): Server {
        if (this.socketServer == undefined) {
            throw new InternalError([
                'There is no websocket server to send through.',
                'One is started for an application that registers a websocket controller,',
                'or whose ZIBRI_DI_TOKENS.WEBSOCKET_OPTIONS_INPUT name an adapterDataSource or set startServer to \'always\'.'
            ]);
        }
        return this.socketServer;
    }

    private validateNoOrphanedControllers(controllers: Newable<unknown>[]): void {
        const orphanedControllers: DiProvider<unknown>[] = getRegisteredProvidersOfVariant(DiVariants.WEBSOCKET_CONTROLLER).filter(c => {
            return isNewable(c.useClass)
                && !controllers.includes(c.useClass)
                && !(MetadataUtilities.getWebsocketControllerData(c.useClass)?.allowOrphan ?? false);
        });
        if (orphanedControllers.length) {
            const message: string[] = ['Error initializing websocket service.', 'Found orphaned controllers:'];
            for (const controller of orphanedControllers) {
                message.push(`  - ${getDiTokenName(controller.token)}`);
            }
            message.push('Did you forget to add them to your websocketControllers array?');
            throw new Error(message.join('\n'));
        }
    }
}
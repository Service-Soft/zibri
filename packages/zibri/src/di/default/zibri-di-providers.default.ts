/* eslint-disable jsdoc/require-jsdoc */
import os from 'node:os';

import { ArchiveService } from '../../archive/archive.service';
import { AssetService } from '../../assets/asset.service';
import { AsyncApiService } from '../../async-api/async-api.service';
import { AuditService } from '../../audit/audit.service';
import { TwoFactorService } from '../../auth/2fa/two-factor.service';
import { AuthRateLimiter } from '../../auth/auth.rate-limiter';
import { AuthService } from '../../auth/auth.service';
import { FidoMetadataService } from '../../auth/authenticators/passkey/fido-metadata.service';
import { PasskeyService } from '../../auth/authenticators/passkey/passkey.service';
import { AuthorizationCodeService } from '../../auth/authorization-server/authorization-code/authorization-code.service';
import { AuthorizationServerService } from '../../auth/authorization-server/authorization-server.service';
import { DpopService } from '../../auth/dpop/dpop.service';
import { EmailVerificationService } from '../../auth/email-verification/email-verification.service';
import { EncryptionKeyCache } from '../../auth/encryption/encryption-key.cache';
import { EncryptionService } from '../../auth/encryption/encryption.service';
import { AesGcmEncryptionStrategy } from '../../auth/encryption/strategies/aes-gcm.encryption-strategy';
import { HashService } from '../../auth/hash/hash.service';
import { defaultScryptCost, ScryptHashStrategy } from '../../auth/hash/strategies/scrypt.hash-strategy';
import { Sha256HashStrategy } from '../../auth/hash/strategies/sha256.hash-strategy';
import { InvitationService } from '../../auth/invitation/invitation.service';
import { RouteAuthConfiguration } from '../../auth/models/route-auth-configuration.model';
import { RoleService } from '../../auth/roles/role.service';
import { RouteAuthService } from '../../auth/route-auth.service';
import { ScimService } from '../../auth/scim/scim.service';
import { ApiKeyService } from '../../auth/strategies/api-key/api-key.service';
import { AccessTokenRevocation } from '../../auth/strategies/jwt/access-token-revocation.type';
import { JwtAuthOptionsInput } from '../../auth/strategies/jwt/jwt-auth-options.model';
import { JwtService } from '../../auth/strategies/jwt/jwt.service';
import { UserService } from '../../auth/user/user.service';
import { BackupService } from '../../backup/backup.service';
import { S3TenantBackupTransportKind } from '../../backup/tenant/s3.tenant-backup-transport-kind';
import { SftpTenantBackupTransportKind } from '../../backup/tenant/sftp.tenant-backup-transport-kind';
import { WebDavBackupTransportUsageFinder } from '../../backup/tenant/web-dav-backup-transport-usage-finder.service';
import { CacheService } from '../../caching/cache.service';
import { CalendarEntryLinkUsageCleaner } from '../../calendar-sync/calendar-entry-link-usage-cleaner.service';
import { CalendarSyncService } from '../../calendar-sync/calendar-sync.service';
import { AlsUtilities } from '../../context/als.utilities';
import { CronService } from '../../cron/cron.service';
import { ChainService } from '../../data-source/chain/chain.service';
import { DataSourceService } from '../../data-source/data-source.service';
import { RepositoryHooks } from '../../data-source/hooks/repository-hooks.model';
import { PdfAccessOptions } from '../../document/pdf-access-options.model';
import { PdfFontOptions } from '../../document/pdf-font-options.model';
import { EmailRateLimiter } from '../../email/email.rate-limiter';
import { EmailService } from '../../email/email.service';
import { LoggingEmailTransport } from '../../email/transports/logging.email-transport';
import { errorHandler } from '../../error-handling/error-handler';
import { EventService } from '../../event/event.service';
import { FileService } from '../../file/file.service';
import { S3TenantFileStoreKind } from '../../file/tenant/s3.tenant-file-store-kind';
import { SftpTenantFileStoreKind } from '../../file/tenant/sftp.tenant-file-store-kind';
import { FileMirrorUsageCleaner } from '../../file-mirror/file-mirror-usage-cleaner.service';
import { FileMirrorService } from '../../file-mirror/file-mirror.service';
import { GlobalRegistry } from '../../global/global-registry';
import { BodySizeLimits } from '../../http/body-size-limits.model';
import { CompressionOptions } from '../../http/compression.middleware';
import { HttpServerLimitsInput } from '../../http/http-server-limits-input.model';
import { HttpServerLimits } from '../../http/http-server-limits.model';
import { KnownHeader } from '../../http/known-header.enum';
import { HttpClient } from '../../http-client/http-client';
import { HttpClientOptionsInput } from '../../http-client/http-client-options.model';
import { LeaseService } from '../../leases/lease.service';
import { defineDateFormat } from '../../localization/define-date-format.function';
import { LocalizeService } from '../../localization/localize.service';
import { LocalizeOptionsInput } from '../../localization/models/localize-options.model';
import { LogLevel } from '../../logging/log-level.enum';
import { Logger } from '../../logging/logger';
import { LoggerTransport } from '../../logging/transport/logger-transport.model';
import { PrometheusMetricsService } from '../../metrics/metrics.service';
import { MultithreadingService } from '../../multithreading/services/multithreading.service';
import { OpenApiService } from '../../open-api/open-api.service';
import { CspOptionsInput } from '../../parsing/html/csp-options.model';
import { Parser } from '../../parsing/parser';
import { WakeUpService } from '../../polling/wake-up.service';
import { RateLimitStoreFailurePolicy } from '../../rate-limiting/limiter/rate-limiter-config.model';
import { RateLimitingService } from '../../rate-limiting/rate-limiting.service';
import { Router } from '../../routing/router';
import { ShareService } from '../../sharing/share.service';
import { MembershipService } from '../../tenancy/membership/membership.service';
import { TenantService } from '../../tenancy/tenant.service';
import { InMemoryTraceBuffer } from '../../tracing/in-memory.trace-buffer';
import { OpenTelemetryTracer } from '../../tracing/open-telemetry/open-telemetry.tracer';
import { MarkdownService } from '../../tsx/markdown.service';
import { FsUtilities } from '../../utilities/fs.utilities';
import { Ms } from '../../utilities/ms';
import { resolveAppRoot } from '../../utilities/resolve-app-root.function';
import { resolveZibriRoot } from '../../utilities/resolve-zibri-root.function';
import { ValidationService } from '../../validation/validation.service';
import { VersioningService } from '../../versioning/versioning.service';
import { TenantWebDavConnectionService } from '../../web-dav/tenant-web-dav-connection.service';
import { WebsocketOptions, WebsocketOptionsInput } from '../../websocket/models/websocket-options.model';
import { WebsocketService } from '../../websocket/services/websocket.service';
import { inject } from '../inject.function';
import { DefaultDiProviderRecord } from '../models/default-di-provider-record.model';
import { DiVariants } from '../models/di-variant.model';
import { ZIBRI_DI_TOKENS } from './zibri-di-tokens.default';

const allThreads: number = os.availableParallelism();

const reserveThreadsMain: number = 1;
const reserveThreadsLibUv: number = Number(process.env['UV_THREADPOOL_SIZE'] ?? '4');

const availableThreads: number = allThreads - reserveThreadsLibUv - reserveThreadsMain;

const maxThreads: number = Math.max(1, availableThreads - 1);
const maxPriorityThreads: number = availableThreads <= 1 ? 0 : 1;

// the memory this process may use, split evenly between its workers and its main thread: what the
// container allows where there is one (constrainedMemory is 0 without a limit), the machine otherwise
const bytesPerMb: number = 1024 * 1024;
const usableMemoryInMb: number = Math.floor((process.constrainedMemory() || os.totalmem()) / bytesPerMb);
const workerHeapShareInMb: number = Math.max(1, Math.floor(usableMemoryInMb / (maxThreads + maxPriorityThreads + reserveThreadsMain)));

// a structured body is read into memory whole, so its default is small; a stream is not held
const defaultMaxBodySizes: BodySizeLimits = { json: '100kb', xml: '100kb', formUrlEncoded: '100kb', formData: '100kb', stream: '10mb' };

export const ZIBRI_DI_PROVIDERS: DefaultDiProviderRecord<typeof ZIBRI_DI_TOKENS> = {
    ZIBRI_PACKAGE_ROOT: { useFactory: () => resolveZibriRoot() },
    ROUTER: { useClass: Router },
    LOGGER: { useClass: Logger },
    LOGGER_TRANSPORTS: {
        useFactory: () => [
            LoggerTransport.console(LogLevel.INFO),
            LoggerTransport.db(LogLevel.INFO)
        ]
    },
    LOGGER_BUFFER_CAPACITY: { useFactory: () => 10000 },
    // how long entries are allowed to gather before they are written, so that entries logged near
    // each other share one write. Zero writes each entry on its own, which is what the batching
    // exists to replace - a request that logs one line would be one INSERT again.
    // Long enough that an application logging a line per request writes once for many of them, and
    // short enough that a crash loses at most a second of entries. Anything shorter stops batching
    // the traffic that made batching worth doing: a service handling a few requests a second is
    // quiet on a 100ms window, so each line would still be written on its own.
    LOGGER_FLUSH_INTERVAL_IN_MS: { useFactory: () => Ms.SECOND },
    ACCESS_LOG: { useFactory: () => false },
    AUDIT_SERVICE: { useClass: AuditService },
    AUDIT_RETENTION_IN_MS: { useFactory: () => undefined },
    AUDIT_MAX_REFUSALS_PER_MINUTE: { useFactory: () => 1000 },
    AUDIT_INTEGRITY: { useFactory: () => 'checkpoints' },
    // long enough that an entry stored just before a checkpoint runs has landed, also from an
    // instance whose clock runs a little behind
    AUDIT_SEAL_DELAY_IN_MS: { useFactory: () => Ms.MINUTE * 5 },
    CHAIN_SERVICE: { useClass: ChainService },
    ARCHIVE_SERVICE: { useClass: ArchiveService },
    LOGGER_CLEANUP_AFTER_IN_MS: {
        useFactory: () => ({
            [LogLevel.DEBUG]: Ms.WEEK * 2,
            [LogLevel.INFO]: Ms.WEEK * 2,
            [LogLevel.WARN]: Ms.WEEK * 2,
            [LogLevel.ERROR]: Ms.WEEK * 2,
            [LogLevel.CRITICAL]: Ms.WEEK * 2
        })
    },
    METRICS_SERVICE: { useClass: PrometheusMetricsService },
    ASSET_SERVICE: { useClass: AssetService },
    BACKUP_SERVICE: { useClass: BackupService },
    GLOBAL_ERROR_HANDLER: { useFactory: () => errorHandler },
    ERROR_PAGE_TEMPLATE: { useFactory: () => undefined },
    // none, so each construct renders as its plain element
    MDX_COMPONENTS: { useFactory: () => ({}) },
    MDX_EMAIL_COMPONENTS: { useFactory: () => ({}) },
    // off, so an application rendering no markdown at runtime needs no package for it
    MARKDOWN_OPTIONS: { useFactory: () => ({ renderAtRuntime: false }) },
    MARKDOWN_SERVICE: { useClass: MarkdownService },
    OPEN_API_SERVICE: { useClass: OpenApiService },
    // the explorer, its scripts and the spec, behind `defaultAuth` like every route that says nothing
    // of its own: the document is every route, model and permission name, which an application
    // requiring a login by default does not hand to everyone, which a default of `{ skip: true }`
    // did. A browser navigating to the explorer carries no Authorization header, so an
    // application that wants it open says so here, `{ skip: true }`, independent of its default
    OPEN_API_AUTH: { useFactory: (): RouteAuthConfiguration => ({}) },
    OPEN_API_EXPLORER_TEMPLATE: { useFactory: () => undefined },
    // undefined names the application itself, which only the services can describe
    OPEN_API_SERVERS: { useFactory: () => undefined },
    ASYNC_API_SERVERS: { useFactory: () => undefined },
    ASYNC_API_SERVICE: { useClass: AsyncApiService },
    PARSER: { useClass: Parser },
    VALIDATION_SERVICE: { useClass: ValidationService },
    DATA_SOURCE_SERVICE: { useClass: DataSourceService },
    REPOSITORY_HOOKS: { useFactory: (): RepositoryHooks => ({}) },
    SCHEMA_LOCK_TIMEOUT_IN_MS: { useFactory: () => Ms.MINUTE },
    SCHEMA_LOCK_HOLD_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    VAL_KEY_TRANSACTION_LOCK_TIMEOUT_IN_MS: { useFactory: () => Ms.SECOND * 10 },
    VAL_KEY_TRANSACTION_LOCK_HOLD_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    // how long open requests get to finish before the rest of the shutdown goes ahead without them.
    // Everything else waits behind this, so it has to leave room inside the orchestrator's own grace
    // period rather than use all of it.
    HTTP_DRAIN_TIMEOUT_IN_MS: { useFactory: () => Ms.SECOND * 10 },
    // narrower than node's own five minutes and one minute, because both of those are shaped for a
    // server on a network somebody trusts. keepAlive is node's default and is here to be raised: only
    // the deployment knows what sits in front of the application.
    // a kilobyte, because below it the encoding header is most of what the client would receive. On
    // rather than off: a client that cannot read an encoding never asks for one, so an application
    // already behind something that compresses only ever finds this doing nothing.
    COMPRESSION_OPTIONS: { useFactory: (): CompressionOptions => ({ enabled: true, thresholdInBytes: 1024 }) },
    // handlerTimeoutInMs bounds the other side of the same request: the three above are all satisfied the
    // moment it has arrived, and nothing after that stops the handler it reached. Thirty seconds
    // because it is long enough that no ordinary endpoint reaches it and short enough that a client
    // still has an answer before it gives up on its own.
    // A hundred headers is what apache and haproxy accept by default, and far above what a browser
    // or a client behind a few proxies sends; node's own 2000 only bounds what the size limit
    // already does. The size is node's own default.
    HTTP_SERVER_LIMITS_INPUT: { useFactory: () => ({}) },
    HTTP_SERVER_LIMITS: {
        useFactory: (): HttpServerLimits => {
            const input: HttpServerLimitsInput = inject(ZIBRI_DI_TOKENS.HTTP_SERVER_LIMITS_INPUT);
            return {
                requestTimeoutInMs: Ms.SECOND * 60,
                headersTimeoutInMs: Ms.SECOND * 15,
                // nginx's own idle timeout towards an upstream, which is the longest of the common ones
                // short of GCP's ten minutes: a proxy keeping a connection longer than the server reuses
                // one the server just closed, and answers 502
                keepAliveTimeoutInMs: Ms.SECOND * 75,
                handlerTimeoutInMs: Ms.SECOND * 30,
                maxHeaderCount: 100,
                maxHeaderSizeInBytes: 16 * 1024,
                ...input,
                maxBodySizes: { ...defaultMaxBodySizes, ...input.maxBodySizes }
            };
        }
    },
    LEASE_SERVICE: { useClass: LeaseService },
    WAKE_UP_SERVICE: { useClass: WakeUpService },
    POLL_MAX_INTERVAL_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    METRICS_REQUEST_DURATION_BUCKETS_IN_MS: { useFactory: () => [50, 100, 200, 500, 1000, 2000, 5000] },
    // every instance collects on its own, so this bounds what the metrics cost the shared data source
    METRICS_DATA_SOURCE_COLLECTOR_INTERVAL_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    PDF_FONT_OPTIONS: { useFactory: (): PdfFontOptions => ({ families: {}, fallbacks: [] }) },
    PDF_ACCESS_OPTIONS: { useFactory: (): PdfAccessOptions => ({ allowedFolders: [] }) },
    TENANT_SERVICE: { useClass: TenantService },
    MEMBERSHIP_SERVICE: { useClass: MembershipService },
    INVITATION_SERVICE: { useClass: InvitationService },
    SHARE_SERVICE: { useClass: ShareService },
    // none: how long a link works and what an expired one does are the application's to say, once it lists an
    // invitation repository
    INVITATION_OPTIONS: { useFactory: () => undefined },
    // how long a shutting down instance waits for work it holds a lease on before taking the lease
    // away. Comfortably inside the shutdown timeout, or the hook is cut off before it can release.
    LEASE_DRAIN_TIMEOUT_IN_MS: { useFactory: () => Ms.SECOND * 10 },
    // how often a lease or a backup that is still waited for says what it waits for. Long enough that a wait
    // which ends normally says nothing, short enough that one which never ends is seen within a minute
    WAIT_REPORT_INTERVAL_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    // a container's hostname is its pod's name, which is what an operator looks for. The pid tells
    // apart the processes of one host
    INSTANCE_ID: { useFactory: () => `${os.hostname()}:${process.pid}` },
    AUTH_SERVICE: { useClass: AuthService },
    ROUTE_AUTH_SERVICE: { useClass: RouteAuthService },
    REVALIDATE_USER_ON_AUTH_CHECK: { useFactory: () => true },
    // none: how many devices a user may stay logged in on is the application's to say
    MAX_LOGINS_PER_USER: { useFactory: () => undefined },
    // off: which addresses an application trusts unverified is its own to say, and turning this on
    // asks for templates and a page of the application's own
    EMAIL_VERIFICATION_OPTIONS: { useFactory: () => undefined },
    EMAIL_VERIFICATION_SERVICE: { useClass: EmailVerificationService },
    // undefined for an application that provides none, which is the one whose roles carry nothing
    PERMISSIONS: { useFactory: () => undefined },
    ROLE_SERVICE: { useClass: RoleService },
    ACCESS_TOKEN_REVOCATION: { useFactory: (): AccessTokenRevocation => 'onExpiry' },
    AUTHORIZATION_SERVER_SERVICE: { useClass: AuthorizationServerService },
    AUTHORIZATION_CODE_SERVICE: { useClass: AuthorizationCodeService },
    AUTH_RATE_LIMITER: { useClass: AuthRateLimiter, variants: [DiVariants.RATE_LIMITER] },
    AUTH_RATE_LIMIT_OPTIONS: {
        // let through rather than refused: a full store means more networks than it has room for
        // tried to get in, and refusing would lock every newcomer out at the one gate everybody
        // passes. Visible as the limiter's error metric and the store's own report
        useFactory: () => ({
            maxAttempts: 20,
            windowInMs: Ms.MINUTE * 10,
            onStoreFailure: RateLimitStoreFailurePolicy.ALLOW
        })
    },
    TWO_FACTOR_SERVICE: { useClass: TwoFactorService },
    // the wait after the first wrong code, doubling with each one after it - so a typo costs a
    // second, and a guesser is down to a few dozen codes a year
    TWO_FACTOR_FAILURE_DELAY_IN_MS: { useFactory: () => Ms.SECOND },
    // a second factor only, unless the application or the route says otherwise. A recent login is
    // the weaker proof - it is the factor the session already rests on - so accepting it is a
    // loosening that has to be stated rather than the default
    REQUIRE_2FA_REAUTH: { useFactory: () => false },
    REQUIRE_2FA_REAUTH_WINDOW_IN_MS: { useFactory: () => Ms.MINUTE * 5 },
    // none, for the same reason: which of a provider's factors the application trusts is its to say
    REQUIRE_2FA_PROVIDER_FACTORS: { useFactory: () => false },
    OTP_HEADER: { useFactory: () => 'x-authorization-otp' },
    OTP_VALIDATION_WINDOW_IN_MS: { useFactory: () => 30_000 },
    OTP_LENGTH: { useFactory: () => 6 },
    PASSKEY_HEADER: { useFactory: () => 'x-authorization-passkey' },
    EMAIL_CODE_HEADER: { useFactory: () => 'x-authorization-email-code' },
    SMS_CODE_HEADER: { useFactory: () => 'x-authorization-sms-code' },
    LOGIN_TICKET_HEADER: { useFactory: () => 'x-login-ticket' },
    // long enough to wait for a code and type it, short enough that a password alone is never worth
    // much for long
    LOGIN_TICKET_EXPIRES_IN_MS: { useFactory: () => Ms.MINUTE * 5 },
    SMS_CODE_LIMITS: { useFactory: () => undefined },
    RECOVERY_CODE_HEADER: { useFactory: () => 'x-authorization-recovery-code' },
    API_KEY_HEADER: { useFactory: () => 'x-api-key' },
    API_KEY_SERVICE: { useClass: ApiKeyService },
    API_KEY_OPTIONS: { useFactory: () => ({}) },
    SCIM_SERVICE: { useClass: ScimService },
    TWO_FACTOR_CODE_OPTIONS: { useFactory: () => ({}) },
    RECOVERY_CODE_OPTIONS: { useFactory: () => ({}) },
    // what authenticator apps show a code for, and the only period most of them generate
    OTP_PERIOD_IN_SECONDS: { useFactory: () => 30 },
    USER_SERVICE: { useClass: UserService },
    PASSWORD_RESET_EMAIL_TEMPLATE: { useFactory: () => undefined },
    JWT_AUTH_OPTIONS_INPUT: { useFactory: () => ({}) },
    JWT_SERVICE: { useClass: JwtService },
    DPOP_SERVICE: { useClass: DpopService },
    DPOP_NONCES: { useFactory: () => false },
    // a proof is remembered as presented for twice this, so it bounds that as well
    DPOP_PROOF_MAX_AGE_IN_MS: { useFactory: () => Ms.MINUTE * 5 },
    DPOP_NONCE_LIFETIME_IN_MS: { useFactory: () => Ms.MINUTE * 5 },
    JWT_AUTH_OPTIONS: {
        useFactory: () => {
            const input: JwtAuthOptionsInput = inject(ZIBRI_DI_TOKENS.JWT_AUTH_OPTIONS_INPUT);
            return {
                accessTokenKey: undefined,
                previousAccessTokenKeys: [],
                accessTokenExpiresInMs: Ms.HOUR,
                refreshTokenSecret: undefined,
                previousRefreshTokenSecrets: [],
                // a refresh token is a live login for as long as it lasts, so this is how long a
                // stolen one is worth stealing. 30 days is the usual "stay logged in" window; 100
                // was a third of a year.
                refreshTokenExpiresInMs: 30 * Ms.DAY,
                // long enough for every tab a browser has open to refresh with the same token once
                // the access token lapsed, and short enough that a stolen token has to be spent
                // within half a minute of its owner spending it
                refreshTokenReuseGraceInMs: Ms.SECOND * 30,
                requireDpop: false,
                ...input
            };
        }
    },
    CRON_SERVICE: { useClass: CronService },
    CRON_EXECUTION_LEASE_IN_MS: { useFactory: () => Ms.MINUTE * 5 },
    CRON_REGISTRATION_LEASE_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    EMAIL_SERVICE: { useClass: EmailService },
    SMS_SERVICE: { useFactory: () => undefined },
    // registered on use, by EmailService as it starts, which adds it to the rate limiters: built at
    // every boot, it would read an EMAIL_CONFIG that an application replacing the email service has
    // no reason to provide
    EMAIL_RATE_LIMITER: { useClass: EmailRateLimiter, register: 'onUse' },
    EMAIL_CONFIG: { useFactory: () => undefined },
    // none in production, the same way EMAIL_CONFIG has none: every transport needs something only
    // the deployment knows - an smtp host and credentials, or an api key - so there is nothing to
    // default to, and EmailService names SmtpEmailTransport when it finds none. On a developer's
    // machine there is no deployment yet, and the mails are logged instead
    EMAIL_TRANSPORT: {
        useFactory: () => GlobalRegistry.getAppData('environment') === 'development' ? new LoggingEmailTransport() : undefined
    },
    FILE_UPLOAD_TEMP_FOLDER: { useFactory: () => FsUtilities.getPath(resolveAppRoot(), '.zibri', 'uploads') },
    // where a backup is written on its way to a transport and read on its way back. On this
    // instance's own disk rather than on shared storage: what lives here is one instance's work in
    // progress, and it needs room for the largest archive being written or restored at a time
    BACKUP_TEMP_FOLDER: { useFactory: () => FsUtilities.getPath(resolveAppRoot(), '.zibri', 'backups') },
    // none, so that stopping a running backup and putting back what a running restore applied fits
    // the 30 seconds most orchestrators give a process before they kill it
    BACKUP_SHUTDOWN_WAIT_IN_MS: { useValue: 0 },
    BACKUP_STOPPING_TIMEOUT_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    // a transport that cannot be reached for a while is the failure a retry is for, and three tries
    // over a few minutes outlast most of those without holding a backup open for an outage
    BACKUP_MAX_ATTEMPTS: { useValue: 3 },
    // one at a time per instance: each resource being stored holds a dump running and a staging file
    // as large as the resource, and an instance that saw ten due started ten of each at once
    BACKUP_MAX_CONCURRENT_RESOURCES: { useValue: 1 },
    BACKUP_RETRY_DELAY_IN_MS: { useFactory: () => Ms.MINUTE },
    BACKUP_RETENTION: { useValue: undefined },
    // about 1 MiB a chunk: an object per chunk keeps 100 GB of new data at about 100 000 objects, and a
    // smaller chunk would deduplicate more only with chunks packed into larger objects
    BACKUP_CHUNKING_OPTIONS: {
        useValue: { minChunkBytes: 256 * 1024, averageChunkBytes: 1024 * 1024, maxChunkBytes: 4 * 1024 * 1024, compressionLevel: 3 }
    },
    // off: reading the chunks back costs the egress of everything read, which an application decides on
    BACKUP_SCRUB_OPTIONS: { useValue: undefined },
    // in effect only for an application declaring TenantBackupTransport
    BACKUP_TENANT_TRANSPORT_OPTIONS: {
        useFactory: () => ({
            kinds: [new S3TenantBackupTransportKind(), new SftpTenantBackupTransportKind()],
            allowedHosts: undefined,
            allowPrivateNetworks: false
        })
    },
    FILE_SERVICE: { useClass: FileService },
    // on this instance's own disk, as what lives here is one store in progress, deleted once it is done
    FILE_STAGING_FOLDER: { useFactory: () => FsUtilities.getPath(resolveAppRoot(), '.zibri', 'files') },
    // in effect only for an application declaring TenantFileStore
    FILE_TENANT_STORE_OPTIONS: {
        useFactory: () => ({
            kinds: [new S3TenantFileStoreKind(), new SftpTenantFileStoreKind()],
            allowedHosts: undefined,
            allowPrivateNetworks: false
        })
    },
    // the route history belongs to the deployment, so it is resolved from the application's root:
    // an installed copy of the framework is the one place it must not land, and that is where
    // resolving it from this file put it for an application that does not bundle.
    VERSIONS_PATH: { useFactory: () => FsUtilities.getPath(resolveAppRoot(), 'versions') },
    // beside the bundle rather than at the application's root, which is where a build copies them
    // to. The two differ on purpose: a version file is written at runtime and read by the next
    // deployment, while a translation is built once and shipped with what reads it.
    TRANSLATIONS_PATH: { useFactory: () => FsUtilities.getPath(__dirname, 'translations') },
    // beside the bundle for the same reason as the translations: a build copies them there and
    // nothing writes to them at runtime. A token rather than a field of the asset service, because an
    // application that does not bundle resolves this file inside the installed framework, and the
    // service derives its public and template folders from it while it is built.
    ASSETS_PATH: { useFactory: () => FsUtilities.getPath(__dirname, 'assets') },
    // a browser asks again every time whether a file changed: a file replaced under the same name
    // is never served stale
    PUBLIC_ASSETS_MAX_AGE_IN_MS: { useFactory: () => 0 },
    FORM_DATA_LIMITS: { useFactory: () => ({ maxFiles: 20, maxParts: 1000, maxFields: 500 }) },
    // none, since how long a password has to be has two answers: longer where it is the only factor
    PASSWORD_POLICY: { useFactory: () => undefined },
    PASSWORD_RESET_TOKEN_EXPIRES_IN_MS: { useFactory: () => 300000 },
    CONFIRM_PASSWORD_RESET_URL: { useFactory: () => undefined },
    FEDERATION_OPTIONS: { useFactory: () => undefined },
    // no default: the page a link opens and the mail it is sent in are the application's
    LOGIN_LINK_OPTIONS: { useFactory: () => undefined },
    // no default: the site passkeys are bound to and the pages allowed to use them are the
    // deployment's, and a guess would bind every passkey to the wrong one
    PASSKEY_OPTIONS: { useFactory: () => undefined },
    PASSKEY_SERVICE: { useClass: PasskeyService },
    FIDO_METADATA_SERVICE: { useClass: FidoMetadataService },
    MULTITHREADING_OPTIONS_INPUT: { useFactory: () => ({}) },
    MULTITHREADING_OPTIONS: {
        useFactory: () => ({
            maxThreads,
            maxPriorityThreads,
            defaultTimeoutInMs: Ms.HOUR,
            defaultPriorityTimeoutInMs: Ms.MINUTE * 5,
            jobClaimInMs: Ms.SECOND * 30,
            maxAttempts: 3,
            workerResourceLimits: { maxOldGenerationSizeMb: workerHeapShareInMb },
            // off, so an application that says nothing installs no compiler: a deployment that
            // ships compiled worker files has no use for one, and a bundle names no .ts file
            enableTsWorkerFiles: false,
            ...inject(ZIBRI_DI_TOKENS.MULTITHREADING_OPTIONS_INPUT)
        })
    },
    // none, for the reason the event retention has none: how long a finished job's row is kept is
    // the application's to say
    THREAD_JOB_RETENTION_IN_MS: { useFactory: () => undefined },
    MULTITHREADING_SERVICE: { useClass: MultithreadingService },
    WEBSOCKET_SERVICE: { useClass: WebsocketService },
    // handlerTimeoutInMs bounds this server's own code, the way the http one does. Thirty seconds for the
    // same reason: long enough that no ordinary event reaches it, short enough that a client hears
    // something before it gives up
    WEBSOCKET_OPTIONS_INPUT: { useFactory: () => undefined },
    WEBSOCKET_OPTIONS: {
        useFactory: (): WebsocketOptions | undefined => {
            const input: WebsocketOptionsInput | undefined = inject(ZIBRI_DI_TOKENS.WEBSOCKET_OPTIONS_INPUT);
            // no default for how long messages are kept: it is how long a client may be away and still
            // be sent what it missed, which only the application knows. Undefined rather than refused
            // here, because a factory is built in every application while it starts; the websocket
            // service refuses it once it knows the application has websockets
            if (input == undefined) {
                return undefined;
            }
            return {
                timeoutInMs: Ms.SECOND * 5,
                handlerTimeoutInMs: Ms.SECOND * 30,
                startServer: 'whenDeclared',
                isAllowedToConnect: () => true,
                maxReplayedMessages: 1000,
                // socket.io's own path and ping settings
                path: '/socket.io',
                maxMessageSize: '1mb',
                pingIntervalInMs: Ms.SECOND * 25,
                pingTimeoutInMs: Ms.SECOND * 20,
                ...input
            };
        }
    },
    HTTP_CLIENT: { useClass: HttpClient },
    HTTP_CLIENT_OPTIONS_INPUT: { useFactory: () => ({}) },
    HTTP_CLIENT_OPTIONS: {
        useFactory: () => {
            const input: HttpClientOptionsInput = inject(ZIBRI_DI_TOKENS.HTTP_CLIENT_OPTIONS_INPUT);
            return {
                defaultTimeoutInMs: Ms.SECOND * 5,
                defaultMaxResponseSize: '10mb',
                maxBodySizes: defaultMaxBodySizes,
                // on by default: an application that never thought about it is the one whose every
                // request would otherwise wait out a timeout against a dependency that is down
                circuitBreaker: { failuresToOpen: 5, openForInMs: Ms.SECOND * 30 },
                redirect: 'follow',
                ...input
            };
        }
    },
    // in effect only for an application whose tenants configure a TenantWebDavConnection
    WEB_DAV_TENANT_CONNECTION_OPTIONS: { useFactory: () => ({ allowedHosts: undefined, allowPrivateNetworks: false }) },
    // in effect only for an application whose tenants configure a TenantWebDavConnection
    TENANT_WEB_DAV_CONNECTION_SERVICE: { useClass: TenantWebDavConnectionService },
    // in effect only for an application that declares CalendarEntryLink
    CALENDAR_SYNC_SERVICE: { useClass: CalendarSyncService },
    CALENDAR_ENTRY_LINK_USAGE_CLEANER: { useClass: CalendarEntryLinkUsageCleaner, variants: [DiVariants.WEB_DAV_CONNECTION_USAGE_CLEANER] },
    // in effect only for an application that declares FileMirrorRequest and MirroredFile
    FILE_MIRROR_SERVICE: { useClass: FileMirrorService },
    FILE_MIRROR_USAGE_CLEANER: { useClass: FileMirrorUsageCleaner, variants: [DiVariants.WEB_DAV_CONNECTION_USAGE_CLEANER] },
    // in effect only for an application that declares TenantBackupTransport. A finder rather than a cleaner: a backup
    // kept through a connection that is gone cannot be restored
    BACKUP_WEB_DAV_CONNECTION_USAGE_FINDER: {
        useClass: WebDavBackupTransportUsageFinder,
        variants: [DiVariants.WEB_DAV_CONNECTION_USAGE_FINDER]
    },
    EVENT_SERVICE: { useClass: EventService },
    EVENT_EXECUTION_LEASE_IN_MS: { useFactory: () => Ms.MINUTE },
    EVENT_SUBSCRIBER_REGISTRATION_TTL_IN_MS: { useFactory: () => Ms.MINUTE },
    // the same as the execution lease on purpose: a failed attempt keeps its grant until that
    // lapses, so a shorter delay here would be a number that never decides anything
    EVENT_RETRY_DELAY_IN_MS: { useFactory: () => Ms.MINUTE },
    // the same number PromiseUtilities chunks by, because it answers the same question: how much of
    // a backlog one instance takes on at once
    EVENT_MAX_CONCURRENT_HOOKS: { useFactory: () => 50 },
    EVENT_HOOK_TIMEOUT_IN_MS: { useFactory: () => Ms.SECOND * 30 },
    EVENT_FINISHED_RETENTION_IN_MS: { useFactory: () => Ms.DAY },
    // none: the framework needs none of them, and each one costs every write of its kind a read and
    // a row, so an application names the ones it subscribes to
    FRAMEWORK_EVENT_NAMES: { useFactory: () => ({}) },
    // no default: keeping every failed event and deleting them after a while are both legitimate,
    // so only the application can say which. Undefined rather than refused here, so that the event
    // service's onAppInit names the token in the error rather than DI failing on it
    EVENT_FAILED_RETENTION_IN_MS: { useFactory: () => undefined },
    TRACER: { useClass: OpenTelemetryTracer },
    TRACE_BUFFER: { useFactory: () => new InMemoryTraceBuffer() },
    // nothing, which is what keeps tracing free of anything outside this process until an
    // application says otherwise. A default of "send to localhost" would have every deployment
    // that never configured a collector making a request every few seconds that nothing answers
    TRACE_EXPORTER: { useFactory: () => undefined },
    CSRF_TOKEN_HEADER: { useValue: 'x-csrf-token' },
    COOKIE_AUTH_SESSION_OPTIONS: {
        useValue: {
            name: 'sessionId',
            sameSite: 'lax',
            path: '/'
        }
    },
    COOKIE_AUTH_REFRESH_SESSION_OPTIONS: {
        useValue: {
            name: 'refreshSessionId',
            sameSite: 'lax',
            path: '/'
        }
    },
    COOKIE_SIGN_SECRET: { useValue: undefined },
    COOKIE_AUTH_SESSION_EXPIRES_IN_MS: { useValue: Ms.DAY },
    // the cookie equivalent of the refresh token above, and the same reasoning
    COOKIE_AUTH_REFRESH_SESSION_EXPIRES_IN_MS: { useValue: Ms.DAY * 30 },
    // for the reason the jwt strategy's refreshTokenReuseGraceInMs gives: a request that was on the
    // wire with the old cookies when another one rotated them must not end the login
    COOKIE_AUTH_REFRESH_SESSION_REUSE_GRACE_IN_MS: { useValue: Ms.SECOND * 30 },
    COOKIE_AUTH_ROW_GRACE_IN_MS: { useValue: Ms.MINUTE * 5 },
    HASH_SERVICE: { useClass: HashService },
    // scrypt first, and it is the one an unqualified hash uses. Sha256HashStrategy is here so that a
    // property can ask for it by name - it is deterministic, so the service refuses it as the
    // default whatever order this array is in.
    HASH_STRATEGIES: { useValue: [ScryptHashStrategy, Sha256HashStrategy] },
    // what one password derivation costs. Roughly 128MB and a few hundred ms each, which is the
    // point - and the reason it is a provider: it is the one security parameter whose right value
    // depends on the host rather than on the framework.
    SCRYPT_COST: { useValue: defaultScryptCost },
    ENCRYPTION_SERVICE: { useClass: EncryptionService },
    ENCRYPTION_STRATEGIES: { useValue: [AesGcmEncryptionStrategy] },
    ENCRYPTION_MASTER_OPTIONS: { useValue: undefined },
    ENCRYPTION_KEY_CACHE: { useClass: EncryptionKeyCache, variants: [DiVariants.CACHE] },
    CACHE_SERVICE: { useClass: CacheService },
    CACHE_INVALIDATION_RETENTION_IN_MS: { useFactory: () => Ms.MINUTE },
    VERSIONING_SERVICE: { useClass: VersioningService },
    VERSION_HEADER: { useValue: KnownHeader.X_VERSION },
    VERSION_QUERY_PARAM: { useValue: 'version' },
    LOCALIZE_SERVICE: { useClass: LocalizeService },
    LOCALIZE_OPTIONS_INPUT: { useFactory: () => ({}) },
    LOCALIZE_OPTIONS: {
        useFactory: () => {
            const input: LocalizeOptionsInput = inject(ZIBRI_DI_TOKENS.LOCALIZE_OPTIONS_INPUT);
            return {
                defaultLocale: 'en-US',
                supportedLocales: {
                    'en-US': {
                        currencyCode: 'USD',
                        defaultDateFormat: defineDateFormat('MM/DD/YYYY'),
                        defaultDateTimeFormat: defineDateFormat('MM/DD/YYYY h:mm A'),
                        defaultTimeFormat: defineDateFormat('h:mm A')
                    }
                },
                localeQueryParam: 'locale',
                defaultTimezone: 'UTC',
                ...input
            };
        }
    },
    RATE_LIMITING_SERVICE: { useClass: RateLimitingService },
    HANDLEBAR_OPTIONS: { useValue: {} },
    DEFAULT_CSP_OPTIONS_INPUT: { useFactory: () => ({}) },
    // no nonce here: the router adds the request's own to script-src as each response is written,
    // which is what keeps a response that outlives its request - a cached page - from handing every
    // later visitor the nonce the first one was given
    DEFAULT_CSP_OPTIONS: {
        useFactory: () => {
            const input: CspOptionsInput = inject(ZIBRI_DI_TOKENS.DEFAULT_CSP_OPTIONS_INPUT);
            return {
                baseUri: ['\'self\''],
                connectSrc: [],
                defaultSrc: ['\'self\''],
                fontSrc: [],
                formAction: ['\'self\''],
                frameAncestors: ['\'self\''],
                imgSrc: [],
                mediaSrc: [],
                objectSrc: ['\'none\''],
                scriptSrc: ['\'self\''],
                scriptSrcAttr: ['\'none\''],
                styleSrc: [],
                ...input
            };
        }
    },
    // dynamic
    CURRENT_REQUEST_CONTEXT: {
        useFactory: () => AlsUtilities.getCurrentRequestContext(),
        scope: 'transient'
    },
    CURRENT_CACHE_CONTEXT: {
        useFactory: () => AlsUtilities.getCurrentCacheContext(),
        scope: 'transient'
    }
};
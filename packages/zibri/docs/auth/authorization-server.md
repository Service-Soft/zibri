---
keywords: [authorization server, oauth, oauth2, client credentials, machine to machine, service to service, access token, authorization code, pkce, refresh token, consent, client id metadata document, cimd, protected resource metadata, mcp]
---

# Issuing tokens to services
A service calls your API, or another service of yours, with an access token your application issues: it exchanges its [API key](./api-keys.md) for a short-lived token at your token endpoint, the OAuth2 client credentials grant. The token acts as the user of the key, for the services it names. A service receiving a token asks your application whether it is active, and whoever holds a token can revoke it. A client that holds no key, such as the connector of an AI assistant, gets one through a person instead: the person grants it a [service account](./api-keys.md#service-accounts) of yours on a consent page, the OAuth2 authorization code grant.

## Key exports
| Export | Kind | Purpose |
|---|---|---|
| `AuthorizationServerController` | function | Defines the routes of the authorization server, for a controller of yours to extend |
| `AuthorizationServerControllerClass`, `isAuthorizationServerControllerClass` | type, function | A controller class `AuthorizationServerController` defined, and the function telling one apart |
| `AuthorizationServerControllerOptions` | type | Who may introspect tokens, and the services tokens may be issued for |
| `ClientAccessTokenAuthStrategy` | class | The [auth strategy](../glossary.md#auth-strategy) issuing the access tokens of clients, and reading them |
| `ClientAccessTokenIssuingAuthStrategyInterface`, `isClientAccessTokenIssuingAuthStrategy` | interface, function | What a strategy issuing the access tokens of clients implements, see [your own token format](#your-own-token-format) |
| `TokenIntrospectingAuthStrategyInterface`, `isTokenIntrospectingAuthStrategy` | interface, function | What a strategy answering at `/introspect` and `/revoke` for its tokens implements |
| `ClientAccessTokenGrant`, `IssuedClientAccessToken` | type | What a token a client is issued may do, and the token |
| `ApiKeyAuthenticationMethod`, `ApiKeyClientAuthentication` | enum, type | How a client proves itself without a secret, see [clients without a secret](./api-keys.md#clients-without-a-secret) |
| `ZIBRI_DI_TOKENS.ACCESS_TOKEN_REVOCATION` | DI token | When an access token stops working once what it was issued for has ended. Defaults to `'onExpiry'` |
| `AccessTokenRevocation` | type | `'onExpiry'` or `'immediately'` |
| `JwtRevokedAccessToken` | entity | The revoked tokens of clients, until they expire |
| `OAuth2Error`, `OAuth2ErrorCode`, `OAuth2ErrorOptions` | class, enum, type | An error answered the way OAuth2 says errors look |
| `AuthorizationCodeOptions` | type | The clients a person may grant access to and where they consent, as `authorizationCode` of the controller, see [letting a person grant a client access](#letting-a-person-grant-a-client-access) |
| `OAuth2AuthorizationRequest`, `OAuth2RefreshToken` | entity | The requests a person decides on, with their codes, and the refresh tokens of the grants |
| `OAuth2AuthorizationRequestCreateData`, `OAuth2AuthorizationRequestConsentData`, `OAuth2RefreshTokenCreateData` | class | What the service of the grant stores those rows with |
| `ZIBRI_DI_TOKENS.AUTHORIZATION_CODE_SERVICE` | DI token | The service of the authorization code grant, replaceable |
| `AuthorizationCodeService` | class | Takes the requests, the decisions, the codes and the refresh tokens of the grant. Replaceable through `ZIBRI_DI_TOKENS.AUTHORIZATION_CODE_SERVICE` |
| `AuthorizationCodeServiceInterface`, `RedeemedAuthorizationGrant`, `AuthorizationRequestParameters`, `PendingAuthorizationRequest`, `AuthorizationConsent`, `AuthorizationDecision`, `ProtectedResourceMetadata` | type | What a service of your own implements, and what the routes of the grant take and answer |
| `ZIBRI_DI_TOKENS.AUTHORIZATION_SERVER_SERVICE` | DI token | The service answering the routes, replaceable |
| `AuthorizationServerService` | class | Answers the routes of the authorization server. Replaceable through `ZIBRI_DI_TOKENS.AUTHORIZATION_SERVER_SERVICE` |
| `AuthorizationServerServiceInterface`, `AuthorizationServerEndpoint`, `TokenRequest`, `TokenPresentation`, `OAuth2ClientCredentials`, `TokenResponse`, `IntrospectionResponse`, `IntrospectedConfirmation`, `AuthorizationServerMetadata` | type | What a service of your own implements, and what it is handed and answers |

## Setting it up
Declare `ApiKey` in the data source your users live in, and register `ClientAccessTokenAuthStrategy`, which issues the tokens and reads them:

```ts
// src/application-options.ts
import { ApiKeyAuthStrategy, ClientAccessTokenAuthStrategy, JwtAuthStrategy, ZibriApplicationOptions } from 'zibri';

export const authOptions: Pick<ZibriApplicationOptions, 'authStrategies'> = {
    authStrategies: [JwtAuthStrategy, ApiKeyAuthStrategy, ClientAccessTokenAuthStrategy]
};
```

The tokens are signed with the access token key of `ZIBRI_DI_TOKENS.JWT_AUTH_OPTIONS_INPUT`, see [signing with a key pair](./auth.md#signing-with-a-key-pair). `JwtAuthStrategy` logs your users in, and `ApiKeyAuthStrategy` takes [API keys](./api-keys.md) sent in a header; register them when you use them.

Then define the routes, below the path you give them:

```ts
// src/controllers/authorization-server.controller.ts
import { AuthorizationServerController, Controller } from 'zibri';

import { PlatformPermissions } from '../models/permissions';

@Controller('/oauth2')
export class CompanyAuthorizationServerController extends AuthorizationServerController({
    introspectionPermission: PlatformPermissions.TOKENS_INTROSPECT,
    resources: ['https://reports.example.com']
}) {}
```

| Option | What it is |
|---|---|
| `introspectionPermission` | The [platform permission](./roles-and-permissions.md#declaring-permissions) a platform role of a caller of `/introspect` carries. Required |
| `resources` | The services tokens may be issued for besides your application, each by an absolute URL without a fragment. Required, `[]` for none |
| `maxClientAssertionLifetimeInMs` | How far ahead a [JWT a client signs](#clients) may expire. A JWT is taken once. One hour by default |
| `acceptedClockSkewInMs` | How far a client's clock may differ from your application's when the times in a JWT it signs are checked. One minute by default |
| `accessTokenExpiresInMs` | How long a token issued to a client lasts. As long as the access tokens of logins by default, `accessTokenExpiresInMs` of `JWT_AUTH_OPTIONS_INPUT` |
| `authorizationCode` | Turns on the authorization code grant, see [letting a person grant a client access](#letting-a-person-grant-a-client-access). Off by default |

The issuer of every token is your application's `baseUrl`, so set it to the URL your clients and services reach.

## The routes
| Route | What it does |
|---|---|
| `POST /token` | Issues an access token to a client |
| `POST /introspect` | Answers whether a token is active, and what it says |
| `POST /revoke` | Revokes a token |
| `GET /.well-known/oauth-authorization-server` | What the authorization server is and where its routes are, at the root of your application |
| `GET /authorize` | Sends a person a client sent to the consent page. With `authorizationCode` |
| `GET /authorization-requests/:authorizationRequestId` | What the client asks for, for the consent page. With `authorizationCode` |
| `POST /authorization-requests/:authorizationRequestId/consent` | Grants the client a service account, and answers where the person goes next. With `authorizationCode` |
| `POST /authorization-requests/:authorizationRequestId/deny` | Refuses the client, and answers where the person goes next. With `authorizationCode` |
| `GET /.well-known/oauth-protected-resource` | What your application is as a protected resource, at the root of your application. With `authorizationCode` |

They read `application/x-www-form-urlencoded` bodies. `/token` and `/revoke` share the budget of the [built-in auth endpoints](./auth.md#how-often-a-caller-may-try).

## Issuing a token
A client sends its API key's id as `client_id` and the key as `client_secret`, in the `Authorization` header:

```
POST /oauth2/token HTTP/1.1
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&scope=reports.read&resource=https%3A%2F%2Freports.example.com
```

or both in the body, beside `grant_type`. The answer:

```json
{
    "access_token": "eyJhbGciOiJFUzI1NiIsInR5cCI6ImF0K2p3dCJ9...",
    "token_type": "Bearer",
    "expires_in": 3600,
    "scope": "reports.read"
}
```

A token lasts for the `accessTokenExpiresInMs` of your controller, and as long as the access tokens of logins without it, see [how long a login lasts](./auth.md#how-long-a-login-lasts). A client asks for a new one when it expires. A client of the [authorization code grant](#letting-a-person-grant-a-client-access) uses its refresh token for that.

| Parameter | What it is |
|---|---|
| `grant_type` | `client_credentials`, or `authorization_code` and `refresh_token` with `authorizationCode`. Required |
| `scope` | The [permissions](./roles-and-permissions.md) the token may use, separated by spaces. Each one is a permission of the API key that a role of its user carries. Without it, the token may use all of them |
| `resource` | A service the token is for, one of `resources` or your `baseUrl`. Send it more than once for several. Without it, the token is for your application |

A request with the token acts as the key's user, holding those of the token's permissions the user's roles carry right now, like a request with the key.

A client sending a [DPoP](../glossary.md#dpop) proof in the `DPoP` header is issued a token bound to its key: the answer's `token_type` is `DPoP`, and a request sends the token with the `DPoP` scheme and a proof of the key, see [binding tokens to a key](./dpop.md). A key created with `requireDpop: true` is issued tokens only for a proof.

## Clients
A client is an API key. It authenticates in one of five ways:

| Method | The client sends | The API key |
|---|---|---|
| `client_secret_basic` | `client_id` and `client_secret` in the `Authorization` header | a [key with a secret](./api-keys.md#creating-a-key) |
| `client_secret_post` | `client_id` and `client_secret` in the body | a key with a secret |
| `private_key_jwt` | a JWT it signed as `client_assertion`, with `client_assertion_type` `urn:ietf:params:oauth:client-assertion-type:jwt-bearer` | holds the public key, or the URL of the client's JSON Web Key Set |
| `tls_client_auth` | `client_id` in the body, beside a client certificate | the [client certificate strategy](./client-certificates.md) finds the key's user for the certificate |
| `self_signed_tls_client_auth` | `client_id` in the body, beside a client certificate | holds the certificate, which may be self-signed |

[Clients without a secret](./api-keys.md#clients-without-a-secret) shows how to create each kind of key.

A JWT a client signs names the key's id as `iss` and `sub`, your `baseUrl`, the URL of `/token` or the URL of the route it calls as `aud`, and carries a `jti`. It expires at most `maxClientAssertionLifetimeInMs` ahead, and is taken once.

A token issued over a client certificate is bound to it: it carries the certificate's thumbprint as `cnf`, and a request sending it is taken only beside the same certificate. The certificate is read by the registered strategy implementing `ClientCertificateAuthStrategyInterface`, see [client certificates](./client-certificates.md).

A request whose client cannot be authenticated, whatever the reason, is answered `401` with `invalid_client`.

## Letting a person grant a client access
Some clients connect only through the OAuth2 authorization code grant, such as the connectors of AI assistants that speak [MCP](../plugins/mcp-plugin.md). The client sends a person to your application, the person logs in and consents on a page of your frontend, and the client is handed a code it exchanges for tokens. What the person grants is a [service account](./api-keys.md#service-accounts) of yours, in one [tenant](../glossary.md#tenant), with permissions of its roles. Turn the grant on with `authorizationCode`:

```ts
// src/controllers/assistant-authorization-server.controller.ts
import { AuthorizationServerController, Controller, Ms } from 'zibri';

import { PlatformPermissions } from '../models/permissions';

@Controller('/oauth2')
export class AssistantAuthorizationServerController extends AuthorizationServerController({
    introspectionPermission: PlatformPermissions.TOKENS_INTROSPECT,
    resources: [],
    authorizationCode: {
        allowedClientIdMetadataUrls: ['https://claude.ai/oauth/mcp-oauth-client-metadata'],
        consentPageUrl: 'https://app.example.com/oauth/consent',
        refreshTokenExpiresInMs: Ms.DAY * 30
    }
}) {}
```

| Option | What it is |
|---|---|
| `allowedClientIdMetadataUrls` | The clients that may ask for access, each by the URL of its client ID metadata document, which is its `client_id`. An https URL with a path, or one on the loopback interface. Required |
| `consentPageUrl` | The page of your frontend where the person logs in and decides. Required |
| `refreshTokenExpiresInMs` | How long a refresh token lasts. Required |
| `authorizationRequestExpiresInMs` | How long the person has to decide. 10 minutes by default |
| `codeExpiresInMs` | How long the client has to exchange the code. 1 minute by default |

A client ID metadata document is a JSON document a client publishes about itself, at the URL that is its id: its name, and the URLs it may be sent back to, its `redirect_uris`. A client names no secret, and authenticates by its code and its refresh tokens alone.

The steps:

1. The client finds your authorization server. Every `401` of your application carries `WWW-Authenticate: Bearer resource_metadata="<baseUrl>/.well-known/oauth-protected-resource"`, and that document names your `baseUrl` as the resource and as its authorization server.
2. It sends the person to `/authorize` with `response_type=code`, its `client_id`, a `redirect_uri` its document lists, a PKCE `code_challenge` made with `code_challenge_method=S256`, a `state`, and `resource`, your `baseUrl`.
3. `/authorize` reads the document and sends the person to `consentPageUrl` with the query parameter `authorizationRequestId`.
4. The consent page logs the person in, reads the request at `GET /authorization-requests/:authorizationRequestId`, and sends their decision: `POST /authorization-requests/:authorizationRequestId/consent` with the `serviceAccountId`, the `tenantId` and the `permissions`, or `POST /authorization-requests/:authorizationRequestId/deny`. Both answer the `redirectUrl` the page sends the person to: the `redirect_uri` of the client with the `code`, or with `error=access_denied`, and the `state` and `iss`.
5. The client exchanges the code at `/token` with `grant_type=authorization_code`, its `client_id`, the `code`, the `code_verifier` and the `redirect_uri`, and gets an access token and a `refresh_token`.
6. Once the access token expires, the client sends `grant_type=refresh_token` with its `client_id` and the `refresh_token`, and gets a new access token and a new refresh token.

Consenting needs the platform permission `service-accounts.manage` and a [second factor](../glossary.md#second-factor) or a [recent login](./two-factor.md#accepting-a-recent-login-instead), as creating a key does. Reading a request and refusing one need a login. `zibri-contract` has `PendingAuthorizationRequestModel`, `AuthorizationConsentModel` and `AuthorizationDecisionModel` for the page.

The grant is an API key of the service account, with the `authenticationMethod` `none`, named after the client and bound to the tenant. It is listed and revoked beside the other keys of the account. Each refresh token is used once, and a refresh moves the expiry of the key to that of the new refresh token, so the grant ends once its client has not refreshed for `refreshTokenExpiresInMs`. A refresh token presented a second time revokes the key, as only a copy of it can be presented again. Revoking the key stops the refresh tokens at once, and the access tokens as [when access tokens stop working](#when-access-tokens-stop-working) says.

> [!WARNING]
> A request whose client is not in `allowedClientIdMetadataUrls`, or whose `redirect_uri` the document of the client does not list, sends the person to `consentPageUrl` with `error` and `error_description` in the query, never back to the client. Show them there.

Clients look for `/.well-known/oauth-protected-resource` at the root of the host, like the [metadata](#metadata) of the authorization server: forward it at your proxy when your `baseUrl` has a path.

## Services receiving tokens
A token names who it is for in `aud`: your `baseUrl`, or the services the client asked for. Your application takes only tokens for itself, and refuses a token for another service with a `401`.

A service of yours checks a token in one of two ways:

- **By the keys.** Sign with a [key pair](./auth.md#signing-with-a-key-pair) and declare `JwksController`. The service verifies the signature with the keys at the `jwks_uri` of the [metadata](#metadata), and checks that `iss` is your `baseUrl`, `aud` is its own URL and the `typ` header is `at+jwt`.
- **By asking.** The service calls `/introspect`, with a key of its own that may use `introspectionPermission`.

## Introspection
A caller authenticates the way a client does, or with any credential your application takes, such as an API key in the `x-api-key` header. One of the caller's own roles has to carry `introspectionPermission`, and a key the caller sends has to list it; otherwise the answer is `403` with `insufficient_scope`.

```
POST /oauth2/introspect HTTP/1.1
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

token=eyJhbGciOiJFUzI1NiIsInR5cCI6ImF0K2p3dCJ9...
```

```json
{
    "active": true,
    "scope": "reports.read",
    "client_id": "6f1c0e5e-6c8b-4a59-9d8e-2b4b1c6f0a77",
    "username": "billing@services.example.com",
    "token_type": "Bearer",
    "exp": 1791712800,
    "iat": 1791709200,
    "sub": "0b8f2d3a-9a1e-4c55-8f0e-5e2d6c1b7a90",
    "aud": ["https://reports.example.com"],
    "iss": "https://api.example.com",
    "jti": "c7d2a4f1-3b8e-4f6a-9c0d-1e2f3a4b5c6d"
}
```

It answers for the tokens of every registered strategy implementing `TokenIntrospectingAuthStrategyInterface`: access tokens of clients and of logins, refresh tokens, and API keys. `scope` holds the permissions a request with the token may use now, in the [tenant](../glossary.md#tenant) it is bound to or in any tenant of its user, and `cnf` what the token is bound to. A token that does not verify, has expired or was revoked, or whose user is gone or [deactivated](./auth.md#deactivating-a-user), answers `{ "active": false }`.

## Revocation
Whoever holds a token revokes it, without authenticating:

```
POST /oauth2/revoke HTTP/1.1
Content-Type: application/x-www-form-urlencoded

token=eyJhbGciOiJFUzI1NiIsInR5cCI6ImF0K2p3dCJ9...
```

A client that authenticates revokes only its own tokens, and is answered `400` with `unauthorized_client` for any other. The answer is `200`, also for a token that is unknown or revoked already.

| Token | Revoking it |
|---|---|
| API key | Revokes the key |
| Refresh token | Ends its login, like a logout |
| Access token of a login | Ends its login |
| Access token of a client | Revokes the token |

Access tokens are revoked only while `ACCESS_TOKEN_REVOCATION` is `'immediately'`, see below. Otherwise revoking one answers `400` with `unsupported_token_type`.

## When access tokens stop working
An access token is a JWT that your application verifies without reading anything, so by default it works until it expires: after a logout, after the client's API key is revoked, after it is revoked itself. Set `ACCESS_TOKEN_REVOCATION` to `'immediately'` and every check of an access token also reads whether what it was issued for still exists:

```ts
// src/providers.ts
import { defineProvider, ZIBRI_DI_TOKENS } from 'zibri';

defineProvider({ token: ZIBRI_DI_TOKENS.ACCESS_TOKEN_REVOCATION, useValue: 'immediately' })
```

| Access token of | Stops working when |
|---|---|
| A login | The login ends: a logout, ending the user's logins, a password reset, deactivating the user, or the token revoked |
| A client | The API key is revoked or expires, or the token is revoked |

This covers every access token of `JwtAuthStrategy` and of `ClientAccessTokenAuthStrategy`. With `ClientAccessTokenAuthStrategy`, declare `JwtRevokedAccessToken` in the data source as well, whose rows are deleted once the token expired. `'immediately'` needs `REVALIDATE_USER_ON_AUTH_CHECK` set to `true`, see [what a credential is worth](./auth.md#what-a-credential-is-worth).

A service that checks tokens by the keys learns of none of this. It asks `/introspect` to find out.

## Metadata
`GET /.well-known/oauth-authorization-server` answers what the authorization server is, for clients and libraries that set themselves up from it:

```json
{
    "issuer": "https://api.example.com",
    "token_endpoint": "https://api.example.com/oauth2/token",
    "introspection_endpoint": "https://api.example.com/oauth2/introspect",
    "revocation_endpoint": "https://api.example.com/oauth2/revoke",
    "jwks_uri": "https://api.example.com/.well-known/jwks.json",
    "response_types_supported": [],
    "grant_types_supported": ["client_credentials"],
    "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post", "private_key_jwt", "tls_client_auth", "self_signed_tls_client_auth"],
    "token_endpoint_auth_signing_alg_values_supported": ["ES256", "ES384", "ES512", "EdDSA", "RS256"],
    "tls_client_certificate_bound_access_tokens": true,
    "dpop_signing_alg_values_supported": ["ES256", "ES384", "ES512", "EdDSA", "RS256"]
}
```

It also lists the methods `/introspect` and `/revoke` take. With `authorizationCode`, it names the `authorization_endpoint`, the response type `code`, the grants `authorization_code` and `refresh_token`, the authentication method `none`, `code_challenge_methods_supported` `S256`, and `true` for `client_id_metadata_document_supported` and `authorization_response_iss_parameter_supported`. `jwks_uri` is there when you declare `JwksController` or a class extending it, and names where that controller publishes the keys. `tls_client_certificate_bound_access_tokens` is `true` when a client certificate strategy is registered.

Clients look for the metadata at the root of your `baseUrl`'s host. When your `baseUrl` has a path, such as `https://example.com/api`, they ask `https://example.com/.well-known/oauth-authorization-server/api`. Forward that URL to `{baseUrl}/.well-known/oauth-authorization-server` at your proxy.

## Your own token format
The authorization server issues its tokens through the one registered strategy implementing `ClientAccessTokenIssuingAuthStrategyInterface`, and reads nothing of them itself. A strategy of your own issuing tokens of another format, such as opaque tokens kept in your database, implements it, and is registered in place of `ClientAccessTokenAuthStrategy`:

| Method | What it does |
|---|---|
| `issueClientAccessToken` | Issues a token to a client, for the permissions, audience and bindings of the `ClientAccessTokenGrant` |
| `introspectToken` | Answers whether a token is one of its own that may be used right now, and what it says |
| `revokeToken` | Revokes a token `introspectToken` answered as active |

It reads its tokens as any strategy does, and answers what a request with one may do in `resolveCredentialLimits`: the token's `permissions`, and the `tenantId` of the grant.

Any strategy implementing `TokenIntrospectingAuthStrategyInterface` is asked at `/introspect` and `/revoke` for the tokens it reads.

## Errors
A refused request answers the way OAuth2 says errors look, and is never cached:

```json
{
    "error": "invalid_scope",
    "error_description": "The client may not use the permissions reports.delete."
}
```

| `error` | Status | When |
|---|---|---|
| `invalid_request` | `400` | A parameter is missing, or the client authenticates in more than one way |
| `invalid_client` | `401` | The client could not be authenticated. With `WWW-Authenticate: Basic` when it sent the `Authorization` header |
| `unauthorized_client` | `400` | A client revokes a token that is not its own |
| `unsupported_grant_type` | `400` | `grant_type` is not one tokens are issued for |
| `invalid_grant` | `400` | The code or the refresh token is not valid, has expired or was used, or the client, the `redirect_uri` or the `code_verifier` does not match |
| `access_denied` | In the `redirectUrl` | The person refused the client |
| `unsupported_response_type` | In the `redirectUrl` | `response_type` at `/authorize` is not `code` |
| `invalid_scope` | `400` | `scope` names a permission the client may not use |
| `invalid_target` | `400` | `resource` names a service tokens are not issued for |
| `unsupported_token_type` | `400` | An access token is revoked while access tokens work until they expire |
| `invalid_dpop_proof` | `400` | The DPoP proof is not valid, or a key requiring one sent none |
| `use_dpop_nonce` | `400` | The DPoP proof carries no nonce your application issued. The answer carries one in `DPoP-Nonce` |
| `insufficient_scope` | `403` | The caller of `/introspect` may not use `introspectionPermission` |

## What gets recorded
| `action` | `outcome` | Carries |
|---|---|---|
| `auth.token.issued` | success / failure | `subject` (the client id), `userId` on success |
| `auth.token.revoked` | success | `userId` |

Revoking any token at `/revoke` is recorded as `auth.token.revoked`, and an introspection by a caller who may not use `introspectionPermission` as `authz.check` with `missing-permission`. See [what gets recorded](./auth.md#what-gets-recorded).

## Requirements
Your data source declares these entities:

| Entity | Needed when |
|---|---|
| `ApiKey` | The authorization server is registered, since its clients are API keys |
| `JwtRevokedAccessToken` | `ClientAccessTokenAuthStrategy` is registered and `ACCESS_TOKEN_REVOCATION` is not `'onExpiry'` |
| `OAuth2AuthorizationRequest`, `OAuth2RefreshToken` | The controller has `authorizationCode` |

How large each table grows, and what deletes its rows, is in [framework tables](../data/framework-tables.md).

## See also
- [API keys](./api-keys.md) — the clients, and creating keys without a secret
- [Client certificates](./client-certificates.md) — clients authenticating with a certificate, and bound tokens
- [Binding tokens to a key](./dpop.md) — tokens that work only beside a proof of the client's key
- [Authentication & authorization](./auth.md) — signing with a key pair, and what a JWT has to prove

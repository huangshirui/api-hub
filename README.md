# API Hub · API 接入中心

V0.2.5 — Independent, configuration-driven external API access for trusted backend applications. 独立部署，不依赖外部业务系统，不使用 D1。Cloudflare Workers + Durable Objects SQLite + Worker Secret.

## Status / 当前状态

V0.2.5 candidate; V0.2.4 production acceptance completed for the console and admin API tester. Node 22+ tests use an in-memory SQLite adapter, mocked upstream and simulated native Access context; they are not an actual Cloudflare runtime integration test. Wrangler installation/build requires network access; no generated lockfile is included until dependencies are resolved. Complete isolated Worker Preview acceptance before production.

## Features / 已实现

- Responsive web console: 首页 / Home, API接入 / Providers, 应用 / Applications; grants and usage in object detail, global usage on Home. Create/edit/disable provider, issue/rotate/disable application key, grant/revoke application-to-provider permissions, view daily usage. Provider credentials are replace-only, never returned by admin API.
- One random 256-bit `ah_…` key per application; server stores SHA-256 digest. Disabled applications and revoked grants are checked against the published KV snapshot for each call; changes are eventually consistent, not immediate.
- One shared Durable Object (`primary`) per Preview or production deployment is the authoritative SQLite control-plane store and usage counter. It publishes a coherent snapshot (app key hashes, grants, API config and encrypted provider credentials) to the `CONFIG` Workers KV binding. Proxy/catalog each read one KV key, not DO; usage writes go to DO asynchronously. No D1, R2 or external business-system dependency. A DO alarm batches config writes (2s scheduling delay), retries failed publication via platform alarm retry; admin refresh shows saved/published revisions and reschedules pending work. No plaintext keys in the snapshot. KV reads use cacheTtl=30; global propagation can take 30 seconds or longer. If snapshot is absent, fail closed; no synchronous DO fallback. A failed publication can prolong stale authorization; monitor status and retry by refreshing admin.
- AES-256-GCM with 96-bit random nonce, provider ID bound as AAD, versioned ciphertext. `VAULT_MASTER_KEY` is a separate Worker secret; store a secure offline backup. V0.1 supports replacing upstream credentials, **not rotating the vault master key**. Never overwrite master key without a migration.
- HTTP transparent reverse proxy and Service Binding use identical Bearer authentication, fixed configured HTTPS Base URL, relative path/method allow rules, credential injection (none, static header/query/multi-field, Basic). Body and responses streamed where supported; redirects rejected; header deadline 20 seconds (not a full stream deadline). No automatic retries. Some headers filtered for safety.
- API catalog returns only granted enabled APIs and public usage docs/examples. External workflow endpoints can be registered exactly like upstream APIs; domain transformation/cache remains external.
- Usage only / 仅统计用量: daily UTC counts by application and provider. Authorization is read-only; after an upstream fetch is attempted, a single asynchronous upsert records the attempt and success/failure (2xx response headers, not complete stream consumption). Denied requests and pre-fetch errors are not counted. Statistics are best effort, not exact billing or quota enforcement; supplier 429 responses pass through. Existing usage is preserved; legacy quota data is not deleted but is ignored.

## 1. Local development

```sh
npm install
npm test
npm run check
# With private deployment configuration set:
npm run build
```

Commit the generated `package-lock.json` after the first successful install. Node >=22.13 is required by the local tests. `npm run build` runs checks/tests then Wrangler dry-run; `npm run deploy` uses Wrangler deploy. Runtime has no third-party npm dependencies. Use `npm run dev` for a local Worker; admin is fail-closed unless a valid native Access context and configured audience/email allowlist are provided. For local testing only, use Wrangler's documented access.dev simulation in an uncommitted local config; never add a production bypass. Do not add a public admin auth bypass for local development.

## 2. GitHub / repository

This is a public, deployment-independent repository. Never commit real deployment values, credentials or business data. Release branches: `preview` for development and acceptance, `main` for production. Build and test before automatic deployments.

## 3. Cloudflare setup / 部署

Use a scoped Cloudflare API token or `npx wrangler login`. Copy the deployment configuration structure below into a private build variable `API_HUB_DEPLOY_CONFIG` (JSON). Use existing, distinct KV namespace IDs when upgrading; creating new IDs would disconnect existing data. The generated `wrangler.deploy.jsonc` is ignored by Git. Never commit it. `wrangler.jsonc` is a generic template, with no real route or resource IDs. Use Wrangler >=4.135.0. Reuse a persistent Preview and separate Access audience, credentials and STORE/CONFIG bindings. Do not deploy Preview with production credentials.

```json
{"domain":"hub.example.com","productionKvId":"<your production KV ID>","previewKvId":"<your preview KV ID>","workerAlias":"hub.example.workers.dev"}
```

`workerAlias` is optional when workers.dev is disabled; include it if a workers.dev Preview alias exists. Set the private build configuration in production and the persistent Preview build settings. Optionally configure a private JSON array of forbidden instance names/domains as API_HUB_HYGIENE_DENYLIST. The hygiene check scans tracked text files and reports locations only; it is not a complete secret scanner or history audit. The generator validates the domain and IDs, adds the route and Preview bindings, and configures `PUBLIC_BASE_URL` and `HUB_HOSTS` for recursion protection. Default Worker name is `api-hub`; an optional `workerName` can explicitly select another deployment. `npm run build` generates the config and performs a dry run. `npm run deploy` and `npm run preview` generate and use the same config. Local builds without a deployment configuration can run `npm test` and `npm run check`; deployment fails closed without private values.

In Zero Trust → Access → Applications, configure a self-hosted application that protects `/`, `/admin/*`, `/api/admin/*` for authorized admins. If protecting the whole hostname, configure **more-specific Bypass** Access apps/policies for `/proxy/*`, `/api/providers`, `/healthz` so clients can use Bearer application keys without browser login. Verify actual path precedence and include exact root URL as necessary. The Worker uses the platform-authenticated ctx.access context, compares its aud to ACCESS_AUD, then obtains the identity via getIdentity() and checks the email allowlist. Cloudflare validates the Access session/token; no application JWKS fetch or manual JWT parsing. No header-based fallback. A Service Binding does not propagate ctx.access and cannot access admin routes. No CORS access by default. Disable legacy Version URLs; protect actual Worker Preview hostnames with Cloudflare Access before entering credentials.

Generate the deployment configuration first (`node scripts/deploy-config.mjs`), then set three required production secrets separately:

```sh
# Generate 32 random bytes encoded in base64; securely back up before entry.
# openssl rand -base64 32
npx wrangler secret put --config wrangler.deploy.jsonc VAULT_MASTER_KEY
npx wrangler secret put ACCESS_AUD
npx wrangler secret put ADMIN_EMAILS
```

- `ACCESS_TEAM_DOMAIN`: legacy setting, no longer read by the application. Existing value may remain for rollback; no new configuration required.
- `ACCESS_AUD`: Audience tag from the relevant Access application.
- `ADMIN_EMAILS`: comma-separated explicitly authorized administrator emails.
- `VAULT_MASTER_KEY`: random 32-byte base64 value. Never copy to code or logs.

Use `npm run preview` from the fixed `preview` branch; reuse the existing Preview named `preview`. Configure its hostname and Access policies, then set the three required test secrets using `npx wrangler preview secret put SECRET_NAME --name <preview>` (replace SECRET_NAME and <preview> with the actual values). For future previews, optional `npx wrangler preview base-config secret put SECRET_NAME` applies to new previews only. Never reuse production secrets. Production after acceptance: `npm run deploy`.

Cloudflare Workers Builds settings: production branch `main`; root `/`; build `npm run build`; deploy `npm run deploy`; enable Preview Builds; preview command `npm run preview`. Do not use legacy `wrangler versions upload`. Build runs check and tests before dry-run bundling. The deployment wrapper suppresses raw Wrangler output because it can contain deployment identifiers; on failure, reproduce the command only in a private local environment. Never paste unredacted diagnostics into public issues. Push routine development changes only to `preview` (Cloudflare may create a new Preview for any new remote branch). Merge `preview` into `main` only after acceptance and release approval. Keep historical feature/fix branches unchanged; the persistent Preview should not be automatically deleted. Set up the first production build only after Preview acceptance, or keep production deployment disabled until acceptance. No GitHub Actions deployment, no D1 setup. The `preview_urls: false` flag disables legacy Version URLs, not isolated Worker Previews.

## 4. First API / 首次使用

1. Open the console and log in through Cloudflare Access.
2. Register a trusted provider with ID `example`, public HTTPS base URL, a narrow allowed method/path list and appropriate auth. Use a real public upstream you are allowed to call; avoid debug/echo endpoints that reveal upstream credentials. Enter credential via console, never in description or example.
3. Create an application `demo`, securely save its key once, grant `demo → example`.
4. Use HTTP or Binding. Wait until the config is published and propagated before calling. Revoking a grant, disabling an app or rotating a key blocks authorizations after KV propagation; old keys or grants can remain usable for 30 seconds or longer, and already authorized requests may complete.

```sh
curl -H "Authorization: Bearer $API_HUB_KEY" https://hub.example.com/api/providers
curl -H "Authorization: Bearer $API_HUB_KEY" https://hub.example.com/proxy/example/allowed-path
```

Worker consumer `wrangler.jsonc` fragment:

```json
{"services":[{"binding":"API_HUB","service":"api-hub"}]}
```

```js
const res = await env.API_HUB.fetch('https://hub.example.com/proxy/example/allowed-path', {
  headers: { Authorization: `Bearer ${env.API_HUB_KEY}` }
});
```

Store the app key in the calling backend's secret storage. Never expose it to browser/mobile client code.

## 5. Acceptance gates / 上线验收

- `npm test` and `npm run check` pass; install Wrangler and lock deps; `npm run build` succeeds; verify real DO migrations and SQLite writes with `wrangler dev` and in an isolated Preview.
- Access login works; forged identity headers, missing native Access context, wrong audience, wrong admin, cross-origin admin writes all denied. Machine routes do not receive an Access login redirect. Preview and production separated.
- Create provider/app/grant; test none/Header/Query/Basic credentials with a trusted upstream; verify internal key is removed, allowed method/path enforced, redirects not followed, upstream raw credential never returned by configured endpoints. Test POST and SSE with real upstreams.
- Unauthorized requests denied; disabled/revoked/rotated old keys denied after KV propagation. Verify missing snapshot fails closed, publish failure retries, Preview KV differs from production, and machine request performs no synchronous DO lookup. Two apps can call the same provider without a Hub quota gate; verify separate daily usage counts and upstream failures. Check real usage statistics and ensure no secret values in logs. Test failure/timeout behavior.
- Test direct vs HTTP Hub vs Binding latency (P50/P95, success, TTFB), actual domestic/overseas upstream reachability and Cloudflare request/DO/KV quotas. Enable only necessary APIs.
- Check console rendering desktop/mobile, backups and Access policies before exposing production.

## Security boundaries / 安全边界

This is a private trusted-admin service, not a public arbitrary-URL proxy. The admin explicitly controls upstream hosts and allowed methods/paths. Host validation disallows IP literals, obvious private suffixes, the current request hostname, and configured Hub hostnames and Preview aliases; it is not a DNS rebinding defense or comprehensive egress allowlist. Use trusted public upstreams only, do not configure credential-reflecting endpoints, internal origins or recursive Hub routes. Never grant a consumer endpoints that can expose upstream credentials or privileged upstream actions. A malicious or compromised upstream can reflect secrets in a response body; a transparent gateway cannot guarantee against that. Admin-controlled metadata must not contain secrets. No WebSocket upgrade, dynamic OAuth, HMAC, mTLS, arbitrary egress or generic cache in V0.1. Limit provider paths/methods according to the supplier and use least-privilege upstream keys. Cloudflare Access policies, real network/stream behavior and security review remain deployment gates.

## Temporary Access diagnostics / 临时认证诊断

During initial acceptance, Workers Logs capture fixed `api_hub_access_denied` reason codes only; invocation logs and traces are disabled. The HTTP response remains `403 admin_forbidden`. Never log JWTs, email values, credentials, headers, or error objects. Review the reason in Workers Observability, then disable temporary log persistence after diagnosis. Native Access context is mandatory; no JWT/JWKS fallback. The audience and email allowlist remain mandatory.

## V0.2 console UX / API接入中心

- Three sidebar destinations, desktop tables and mobile cards, right-side modal drawer with read-only detail and explicit create/edit; separate authorization edit mode with per-operation save. Unsaved changes require confirmation. One-time application keys remain in memory until explicitly hidden or confirmed closed; never read back credentials.
- Server-side query controls: `GET /api/admin/providers` and `/api/admin/apps`, `q`, `status=all|enabled|disabled`, `sort=name|id|status`, `dir=asc|desc`, `page` (1-based), `size` (10/20/50/100 UI, 1–100 API); response `items,total,page,size,tags,sync`. Providers also support repeated `tag` (OR), `auth=all|none|query|header|bearer|basic|custom|unknown`. Other conditions AND together; deterministic ordering before LIMIT/OFFSET. `related=<opposite-kind-id>&grant=all|granted|ungranted` queries grant relationships. `GET /api/admin/{providers|apps}/:id` returns read-only item, grant count, bounded 30-day aggregate usage and sync; `GET /api/admin/overview` returns totals and daily trend. Legacy `state` remains for compatibility but console no longer uses it. Existing Access and origin checks remain.
- Provider config gains optional `tags` (NFC-trimmed, exact unique, at most 20 tags, max 48 chars each) and safe `authMode` classification. Existing configs default to no tags and unknown auth mode until credentials are replaced; preserving existing credentials preserves mode/tags, never decrypts in listing. No schema migration; tags are organizational only and never grant authorization. Provider save accepts optional `mode=create|edit` to reject duplicates/missing records; omitted mode preserves legacy upsert semantics. No timestamps in existing models: sorting by name, ID or status rather than fabricated creation/update dates.
- Usage was UTC in V0.2; V0.2.5 uses a configurable uniform reporting calendar; no quota enforcement. Dashboard shows recent 14-day trend. No online API tester in this release. Preview access URLs and separate test secrets must be configured before interactive online acceptance.

### Persistent Preview / 固定测试环境

Reuse the persistent Preview named `preview`, linked to the `preview` Git branch. Configure a private custom-domain Preview endpoint and protect any workers.dev alias with Access. Keep its independent secrets, KV, DO and identity; never copy production credentials. Git Builds may create Previews for other remote branches, so avoid creating unnecessary remote refs.

## V0.2.1 UI refinement / 界面精细化

Based on the project UI/UX standard: a single page heading with actions, no default subtitles, official vendored Lucide 0.468.0 SVGs (ISC; see LICENSE-LUCIDE), consistent control sizing and Select chevrons, centered navigation footer, concise copy. No backend, authentication, permissions, storage or data model changes apart from the reported health endpoint version. Existing list and drawer interactions are retained. Desktop/mobile visual acceptance remains a separate requirement.


## V0.2.2 Provider validation & API test / 表单与诊断

Required markers and inline validation in create/edit; structured errors return `{error,field?}` without submitted values. `vault_encrypt_failed` / `vault_decrypt_failed` are separate 503 errors; logs contain fixed diagnostic codes only. Never rotate or replace an existing vault secret without a migration plan.

`POST /api/admin/providers/test` (native Access admin + same-origin only) accepts `source: "draft", provider: {...}` or `source: "saved", id`, and `method,path,params,headers,body,confirmWrite`. Draft uses form config, does not save; an edit retaining saved credentials cannot change the base URL for the test. Saved config is read from the authoritative DO (not KV), independent of app grants and publishing lag. It is an administrator diagnostic, not proof of app authorization. Non-GET/HEAD/OPTIONS requests require explicit confirmation. Methods and paths must be allowed by that provider. HTTPS target validation, no redirects, 15s timeout including text response reading, 32 KiB text request body / 64 KiB response cap, selected response headers, literal/URL/JSON-escaped known credential redaction; oversized and non-text responses omitted. Arbitrarily encoded or transformed upstream values cannot be guaranteed redacted. Never send a test to untrusted upstreams. Test calls consume real upstream quota; no app usage rows or config updates, no test history. HTTP success is not provider-specific business success.

No schema migration, no proxy/data-plane changes, no external UI dependencies.

## V0.2.3 Vault diagnostics / 加密诊断

Authenticated GET `/api/admin/vault/self-test` returns only `{ok,runtime,configured}`; each result contains `ok`, `passed` and optional fixed `failed` stage. Synthetic AES-GCM v1 round-trip uses a temporary random key as control and the configured Secret separately, no data writes or upstream requests. Save/decrypt failures preserve existing 503 error codes and add a fixed `stage`; logs never include raw exceptions, credentials or key material. Existing ciphertext format/AAD are unchanged. Do not rotate an existing vault key to troubleshoot.

## V0.2.4 List layout / 列表布局

Shared name/ID left alignment, separate provider authentication and classification columns, fixed responsive table column definitions shared by loading skeletons, mobile cards with independent auth/tag metadata. No admin API, permission, provider data, storage or encryption changes; only UI and reported version. Shared UI/UX standard V1.2 table rules.

## V0.2.5 Reference quotas / 每日参考额度

Optional `dailyQuota` (integer 1–1,000,000,000; null clears; omitted preserves existing). Legacy `limit` and `period` remain ignored. Quota is informational, not enforced, based on all application upstream attempts including failures; admin tester and direct external calls excluded. Current quota is a reference for historical bars, not historical quota. The data plane still reads one KV and records one asynchronous usage upsert; quota fields are not needed in the edge snapshot. Home shows enabled providers at >=80%, provider detail/usage shows today's progress and reference line.
 
`USAGE_TIME_ZONE` (Text, default UTC) is shared by all reporting and reminders. Invalid timezone falls back to UTC with a fixed warning. Historical day buckets are unchanged; changing zone mixes the boundary day's old and new calendar records and can make comparisons/alerts inaccurate during transition. Configure before regular use; do not change frequently. Date is taken when upstream attempt begins, calendar arithmetic handles DST.

Cron `*/15 * * * *` is in wrangler.jsonc; edit there to change. Native EMAIL binding uses `PUBLIC_BASE_URL` for per-provider detail links and `EMAIL_FROM` (required plain Text runtime environment variable, not a Secret; no default value; use an address on an onboarded sending domain) and existing `ADMIN_EMAILS` (Secret, verified recipients on Free). Set `EMAIL_FROM` under production Worker Settings → Variables and Secrets → Text; do not add it to source, build configuration or Wrangler template. `PUBLIC_BASE_URL` is generated from private deployment configuration, not inferred from untrusted request headers. No configured sender or valid public base URL means no notification is claimed or sent. keep_vars preserves dashboard variables across deploy. Missing mail configuration logs fixed code and leaves alerts unclaimed. Per provider/calendar day reserve once in DO SQLite quota_notifications, then send a combined HTML email with plain-text fallback outside DO. Store sent/failed; a crash after reservation or ambiguous send can miss a reminder rather than duplicate. "sent" means binding accepted, not inbox delivery. No automatic retries, no alert data on public endpoints. Checks sample current calendar day only; a threshold crossed after the final check before midnight may be missed. Preview has no cron and no EMAIL binding; no public test trigger. Use mocked scheduled handler/SQLite tests and local scheduled testing; validate actual production mail after explicit release.

## Performance metrics / 性能统计 (V0.2.6)
- Authorized proxy calls return a Hub-generated `Server-Timing` header: `hub_auth`, `hub_kv`, `hub_credential`, `hub_upstream`, `hub_gateway`, `hub_total`, each with numeric `dur` in milliseconds. The upstream header is replaced, not trusted. Total is Worker wall time to response headers or transport error, not client round-trip or full response download. Workers timers cannot precisely profile CPU-only work. Upstream includes network wait; gateway is total minus upstream.
- Each attempted upstream request continues to use the same single asynchronous usage upsert. Additive SQLite migration adds sample count, sums and maxima to existing daily rows; old unmeasured attempts remain counted but excluded from latency averages. No extra index or per-request DB row. Home/API/app statistics use weighted daily and 30-day averages and maxima, with newest dates first.
- Admin diagnostic reports `hub_config` (saved configuration lookup), `hub_credential`, `hub_gateway`, `hub_upstream`, `hub_total`, and `hub_body` (bounded response read, separate from total). It sends the same numeric metrics in HTTP headers and JSON for display; it does not meter app usage.
- Optional runtime Text `SLOW_REQUEST_MS`: positive integer threshold in milliseconds; absent, invalid or zero disables logging. Only fixed stage numbers, provider/app IDs and HTTP status are logged; never URL, parameters, headers, body or keys. No change to invocation logs or traces.

### Quota email reliability
Only explicit rate-limit or onboarding-not-ready errors are retried on later cron runs, at most three attempts per provider/day. Unknown or ambiguous outcomes are not retried; accepted messages are not proof of inbox delivery. Legacy failed rows remain terminal until individually reconciled. Logs contain allowlisted error codes only.

Optional runtime `QUOTA_RECOVERY_DAY` (YYYY-MM-DD): explicitly allow one final attempt for legacy failed notifications on that usage day only, after operator checks delivery evidence. New terminal rejections, uncertain sends and sent notifications are never recovered by this switch. Remove after use. Preview never sends real mail.

### Quota email presentation / 额度邮件样式
The native EMAIL binding sends both HTML and plain text with sender display name `API Hub`. Each provider has a separate card, orange near-quota and red reached/exceeded status, used/reference/remaining counts, actual percentage and capped progress bar, and its existing detail link. Inline styles and presentation tables, escaped dynamic content, no remote images or scripts. No changes to quotas, deduplication, retries, schedules or deployment variables. Preview uses synthetic data only.

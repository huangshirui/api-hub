# API Hub engineering instructions / 工程约定
- Independent project; no external business-system or D1 dependencies. Durable Objects SQLite owns authoritative configuration, grants and counters; publish a coherent encrypted config snapshot to Workers KV for edge reads. No synchronous DO calls on the proxy or catalog path. Configuration propagation is eventually consistent; keep preview KV separate from production.
- Never commit credentials. Encrypt upstream credentials with AES-256-GCM; hash application keys. Never log request bodies, authorization headers or secret values.
- Admin routes require platform-authenticated Cloudflare Access context (ctx.access), exact configured audience and admin email allowlist; never trust client identity headers; machine routes require application keys, including Service Bindings. Default deny. Fixed configured HTTPS upstream; no arbitrary destinations or redirects.
- Configuration over provider-specific code. Keep domain services external. MVP records usage only; no Hub-side quota enforcement.
- Before deployment run npm test and npm run check, review Wrangler config and verify Access and secrets. No unverified production deployment. Use exactly one persistent Worker Preview named `preview` for validation; do not create separate staging Workers or feature-specific Previews. Keep Preview and production secrets and storage separate.
- Update README for contracts and migrations; preserve existing data on schema changes.

## Console UX / 控制台交互规范
- Name: API Hub / API接入中心. Exactly three primary sidebar destinations: 首页、API、应用. Responsive desktop sidebar/table and mobile sidebar/card layouts.
- Right-side responsive drawers for read-only detail, explicit edit and create. Detail tabs share a consistent top edge and scrollbar gutter; show ID and status only in Basic Information, not above other detail tabs. No editable detail by default; confirm discarding dirty forms. Never expose saved credentials; new application key shown once only.
- All daily usage trend charts (home, API and application detail) render newest date first, including days with zero calls. Ordering is presentation-only and does not change reporting periods or aggregation.
- Provider/application lists use server-side search, filters, sort and pagination; preserve query/page/scroll when navigating or closing drawers. Use shared loading, empty, error, refresh and save patterns; reflect saved/published/propagation separately.
- Providers have optional reusable multiple classification tags (OR within tags, AND across filters); classification never affects authorization. Grants and usage live in home/detail, no extra primary menu. V0.2.2 adds admin-only diagnostic API testing in provider create/edit/detail; never a machine proxy or grant bypass, no persisted draft or app usage. Fixed configured HTTPS base and allowed methods/paths, block redirects, bounded time/body/response, redact known credentials; explicitly confirm potentially mutating methods.

## Release branches / 发布分支规范
- `preview` is the only development and acceptance branch connected to the persistent Preview. All routine feature work and bug fixes go there. Merge into `main` only after acceptance and explicit release approval.
- `main` is the production branch. Never push new remote feature/fix branches in normal development: Cloudflare may provision a Preview for every such branch. Local branches are fine. Preserve existing historical refs without pushing new commits to them.
- Reuse the same Preview ID, configuration, test data and access protection across versions; keep Preview and production credentials, KV and DO isolated. Do not delete/recreate the persistent Preview during routine release cleanup.

## Shared UI/UX standard / 共享界面设计规范
- The following self-contained rules are the project design standard. Apply them before any UI change.
- Lucide SVG only for functional icons, locally vendored or bundled; no Unicode/emoji substitutes. One content-page header and title, actions in same header; no default subtitles or repetitive descriptions. Center sidebar footer. Keep meaningful security, error and data semantics.
- Use coherent design tokens, 36px desktop and 44px mobile main controls, 12px Select chevron inset with text clearance; consistent focus, disabled and hover. Preserve existing functionality and stable visual baseline.
- Compare actual desktop and mobile screenshots against the stable version, including empty/loading/error states and drawers; check overflow, alignment, navigation, list state and keyboard. Unit tests alone are not visual acceptance. Record blocked visual checks rather than marking them passed.

- Forms mark required fields with a red asterisk and accessible required semantics; conditional auth requirements follow selected mode. Map server errors to fields, focus first invalid field, preserve entered values. Separate input, vault and upstream failures; log only fixed safe diagnostic codes.

- Table headers and body align; primary name and secondary ID share a left edge. Text actions must not inherit centered button layout. Keep independent semantic columns separate where space permits; adapt to mobile cards. Loading skeleton uses the same column definition and responsive layout. Validate populated data (including long names/IDs and tags), not just empty tables.

- V0.2.5 dailyQuota is an optional informational reference only; never gate proxy requests. Uniform usage calendar uses USAGE_TIME_ZONE (default UTC); preserve single asynchronous usage upsert. Cron checks daily aggregates independently, reserve notification per provider/day before sending; recipient ADMIN_EMAILS, sender EMAIL_FROM (required plain Text runtime variable, not a Secret; no default or real address in source). Never send real notifications in Preview; do not expose an HTTP trigger. No cron or email work on proxy path.

- V0.2.6: measure request wall time to upstream response headers or transport failure, report hub-auth/kv/credential/upstream/gateway/total via fixed numeric Server-Timing metrics (underscore names); overwrite upstream timing, never reflect credentials. Admin tester uses its own config lookup and reports body-read separately, never increments application usage. Extend existing daily row with sample count, sums and maxima; no extra per-request KV/DO calls, logs disabled by default (optional SLOW_REQUEST_MS). Historical unmeasured calls excluded from latency averages. Display missing values as em dash, trends newest first. Do not change time zone or runtime secrets during release.

## Public repository hygiene / 公开仓库安全规范
- Never commit real deployment domains, tenant identifiers, resource IDs, email addresses, private project names, internal documentation URLs, real business data, tokens or credentials. Use reserved example domains and fictional fixtures. Vendor and platform names required by the implementation are allowed.
- Keep deployment configuration in private build/runtime variables; generated Wrangler configuration is ignored and must never be committed. Never print build configuration, secret values or real tenant identifiers to build logs. Do not copy production data into tests.
- Run repository hygiene checks and secret scanning before every push; inspect Git history separately. Do not rewrite shared refs or rotate vault keys without an approved recovery plan.

- Legacy quota recovery requires explicit operator confirmation of delivery evidence and a matching QUOTA_RECOVERY_DAY; one final attempt only. New terminal rejections and uncertain sends are excluded.

- Quota email presentation: send HTML and plain text together using the native binding and fixed API Hub display name; keep runtime sender address and existing detail links, escape all dynamic HTML, cap progress width at 100% without hiding actual usage, use inline styles and presentation tables, no remote images/scripts. No change to quota, claim/retry semantics or Cron. Use synthetic fixtures; actual inbox acceptance requires production release approval.

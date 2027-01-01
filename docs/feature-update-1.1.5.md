# Cloudder v1.1.5 implementation

Internal technical documentation. The initial website delivery preserved the
v1.1.4 native downloads and production What's New entries. A subsequent explicit
request authorized the v1.1.5 GitHub Release and matching native installers;
see [release notes](releases/v1.1.5.md). Production What's New entries remain separate.

## Features

- Profile status supports 25 Unicode code points, editing and removal. About Me
  reuses profiles.bio, expanding its constraint from 300 to 500 characters. Existing
  biographies survive the migration. Both are plain text.
- YouTube and Twitch each accept one URL. Platform marks use Lucide's custom icon
  renderer. Client validation and database constraints accept only HTTP(S) and the
  specified exact hosts, rejecting credentials, ports, escaped authorities,
  impersonation domains, malformed escapes and unsafe schemes. External links use
  noopener/noreferrer and a new tab. These fields use their explicit allowlist;
  no global AutoMod domain approvals are added.
- All new profile information follows existing visibility and block rules. It is
  returned with the existing profile request, without another request.
- Up to three pending/accepted collaborators share one original post. Invitations
  are selected in the composer or managed from Post options. Notifications offers
  Accept/Decline even if optional account notices are disabled. Invitation/result
  notices follow existing account notification preferences. Acceptance is explicit.
  Owners remove members; members can leave. Only the owner edits the post. Accepted
  posts appear on participating profiles; deletion cascades without content copies.
- Both parties must be able to read one another when inviting/accepting. A private
  author's post retains its original audience. Privacy is checked on every read.
  Blocking an owner/member retires that relationship. Members can still leave an
  inaccessible post, and owners can remove memberships from unpublished posts.
- Invitations on posts requiring AutoMod review remain hidden until publication;
  delivery waits for approval. Scheduled posts can add collaborators through Post
  options after publication.
- Search and Discover support specific dates and inclusive local ranges alongside
  existing term/category/format/order filters. Date-only search works. Each local
  midnight is calculated independently for 23/25-hour daylight-saving days. UTC
  bounds filter created_at before the existing 13-row page limit. Without dates,
  the existing query path stays in use. Invalid ranges issue no search request.
- Post images upload sequentially after selection with previews, states, real byte
  progress, cancellation and retry. Publish waits for all images. At 100% transferred,
  the UI still shows server validation/storage finishing until confirmation. XHR
  preserves existing server image validation and private Storage. Stable UUIDs plus
  a server checksum lookup recover completed uploads after lost responses without
  another file. No progress updates are stored in SQL.
- Comments have one reply level, lazy paginated batches, expand/collapse and
  author editing/deletion. Existing owner/admin moderation applies. Loaded reply
  pages remain mounted when collapsed. Parent deletion cascades. AutoMod, duplicate
  checks, rate limits, restrictions, blocks and privacy remain enforced. Replies
  notify the parent author, respecting comment preferences and excluding self.
  A mention of that parent in the same reply does not add a second notification.

## Migration and security

Apply supabase/migrations/20270101011051_profile_collaborations_replies_115.sql after
20261231221346_admin_system_messages.sql. The migration was created with the CLI.
Compare remote history and dry-run first; never replay an applied migration.

The migration adds only profile_status, youtube_url and twitch_url to profiles;
parent_comment_id to comments; and one post_collaborators table with a composite
primary key, status and timestamps. Existing records remain. New indexes cover
parent_comment_id/created_at/id for reply batches and user_id/status/post_id for
memberships. Existing author/date indexes are reused; no date index is added.

The checked RPCs remain the access boundary. Private, non-exposed base functions
preserve existing session, maintenance, moderation, deactivation and ban checks.
New helpers have explicit execution grants/revocations. There are no client secrets
or new direct write grants.

- read_collaborators permits allowed accounts to see visible accepted members;
  pending/status rows are restricted to owner/invitee. Direct writes are revoked.
- Invitation transitions and seat allocations lock the original post. A trigger
  enforces the three-seat cap, rejects self-invitation and immutable identities.
- read_comments now checks parent visibility. A trigger enforces same-post,
  top-level parents and prevents moving comments between posts/parents.
- Database constraints enforce profile lengths and platform URLs.
- completed_upload is service_role-only. The Edge function derives identity from
  Auth/session validation and checks image bytes, MIME, purpose, dimensions and size
  before writing/reusing a path.

Existing cleanup removes unreferenced completed media older than one hour, protecting
recent composers/tabs. Closing an image composer aborts transfers and requests that
cleanup. A cancelled request may finish on the server; retry reuses its stable path,
or a later cleanup removes it when old enough. A composer left open over an hour
remains subject to the existing stale-upload behavior. No scheduled cleanup jobs,
new Realtime subscriptions or polling loops were added.

## Validation

Use the existing locked dependencies, and set BROWSER_EXECUTABLE to the installed
Brave executable before browser tests. Run:

    npm test
    npm run build
    node tests/preview.mjs
    npm run hosted
    npm run sync

tests/update115.mjs exercises real disposable PostgreSQL migrations/RPCs for Unicode,
URL constraints, privacy, lifecycle/limits/ownership, atomic post-and-invitation
rollback, blocks/deletes, reply nesting/AutoMod/notifications, DST boundaries,
combination filters and pagination. The lock is inspected. PGlite serializes
transactions; this is not a multi-connection concurrency load test.

tests/upload115.mjs runs the actual client and Edge handler with controlled
transports: progress, cancellation, timeout, network/server errors, stable retry IDs,
authorization and lost-response idempotency after successful Storage completion.

tests/update115-browser.mjs extends the existing Brave suite against the real
disposable database: profile/links, invitations and accept/decline/removal, profile
posts, reply editing/deletion/collapse cache, date pagination, cancelled/failed/retried
uploads with publish gating, and 320px layouts. Existing authentication, social,
admin, moderation, sessions and maintenance regression coverage remains. No tests
create production users, posts, notifications or update-log fixtures.

Physical Android networking/file selection and real OAuth provider consent still
need device checks. A debug build/sync validates packaging, not those device flows.

## Files changed

- github/src/components/ProfileEditor.jsx, Composer.jsx and Post.jsx; new
  Collaborators.jsx and PlatformIcon.jsx.
- github/src/pages/Profile.jsx, Feed.jsx and Notifications.jsx.
- github/src/services/api.js and images.js; hooks/usePage.js; utils/dates.js;
  new utils/profile.js; main.jsx and new styles/update115.css.
- supabase/functions/account/index.js and the migration above.
- New tests/update115.mjs, upload115.mjs and update115-browser.mjs; integration in
  tests/browser.mjs and the root test script.
- Root/web package manifests and lock version metadata, Android source version/code,
  README and this internal report. Capacitor refreshes generated Android web assets;
  these generated files are excluded from the publication checkout.

## Deployment order

1. Finish database, client, Brave and production-bundle checks.
2. Announce the schema change, compare history and apply only the new migration.
3. Deploy account with --no-verify-jwt --use-api, preserving internal Auth/session
   checks. Old clients remain compatible.
4. Publish website source through the existing Vercel-connected main branch.
5. Verify migration/function status, advisory results, live assets and signed-out
   endpoint checks. Compare record counts and production update-log digest.

The initial website deployment left native installers, manifests and GitHub Releases
unchanged. The later authorized release provides v1.1.5 Windows/Android installers.

## Delivery validation results

- Existing PostgreSQL regression suite and new v1.1.5 database cases: passed.
- Upload client/Edge failure and idempotency cases: passed.
- Existing account, push, release and sign-in email security suites: passed.
- Existing and new headless Brave interaction suites: passed.
- Production Vite build and preview at six screen sizes: passed.
- Capacitor Android sync and Gradle assembleDebug: passed (version 1.1.5, code 9).
- Production migration and account function deployment: completed. Live RLS,
  denied direct writes, service-only media lookup and spoofed URL rejection checked.
- Production content counts and What's New/release-cache digests matched the
  pre-migration snapshot. No new critical/warning advisor findings were introduced.
  The pre-existing leaked-password-protection warning remains; the newly created
  collaborator lookup index is informationally unused until feature traffic starts.

Device-only flows and a real multi-connection concurrency load test remain the
validation limits described above. No additional service configuration is required.

The authorized native release also passed both Windows CTest checks and Android
assembleRelease. APK verification confirms version 1.1.5/code 9, a non-debuggable
build, all new interface features/native plugins and the same signing certificate
as v1.1.4. The unsigned Windows app and installer both report version 1.1.5.

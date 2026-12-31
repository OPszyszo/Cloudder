# Cloudder 1.2 website update

The previous distributed apps are **v1.1.4**. This update changes the website and shared source. It does not create a GitHub Release, replace the public EXE/APK, or announce a nonexistent app download. Windows loads the hosted interface; Android includes the shared interface on its next build.

## Features

| Feature             | Location                                                  | Behavior                                                                                                                                                                                                                                                                     |
| ------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile QR | QR icon beside @username on a profile | Local PNG containing the production profile URL. No upload/database write/QR service. Android uses a temporary cache file and the native share/save sheet. |
| Deactivation        | Settings → Account                                        | Confirmation hides profiles, content, relationship lists and interactions. Data retained. Other Auth sessions and push subscriptions removed. Secure sign-in offers Reactivate. Suspension/deletion take precedence. The last active admin must appoint another admin first. |
| Scheduling          | Composer → Schedule for later; /scheduled                 | Five scheduled/failed posts maximum, serialized per account in PostgreSQL. Local time converted to UTC. Edit, cancel or publish now. Link/word checks repeat at publication.                                                                                                 |
| Pending posts       | /pending                                                  | Owner-only history, editing/removal and moderator reasons. Unpublished posts are excluded before feed/search pagination, hashtag counts, interactions, media access and mentions.                                                                                            |
| Trends              | Home/Discover sidebar                                     | Twelve cached hashtags, seven-day public window, distinct authors. One account counts once per tag. Privacy/removal clears the cache immediately. Page views only check visibility of cached candidates; no ranking refresh. Counts can lag 15 minutes.                      |
| Suggestions         | Suggested for you                                         | Four of 200 recent public candidates, ranked by public second-degree follows. Private intermediaries and private/blocked/suspended/deactivated targets excluded. Existing follows, requests and persistent dismissals respected. No browsing history or fingerprint.         |
| Sign-in alerts      | Notifications; Settings → Security                        | One event per real Auth session. Refreshes/tabs do not duplicate it. Device labels are descriptive hints, not proof of identity.                                                                                                                                             |
| Suspicious sign-ins | Admin → Security Events                                   | Five new verified sessions in ten minutes produce one extra warning per UTC hour. Advisory only; no account lock. Existing Supabase Auth rate limits remain. No IP history, passwords, raw user agents or failed-password logs are collected.                                |
| Account setup | First sign-in after creating an account | Avatar, username, display name and bio, followed by bounded suggestions with follow/unfollow. Completion is stored per account. Existing accounts are backfilled as complete. No tour or replay in Settings. |
| What’s New          | /whats-new; admin editor                                  | New/Improved/Fixed entries, internal links, create/edit/delete. Future dates hidden. Ordered by date, numeric version and ID.                                                                                                                                                |
| Feedback | Settings → Feedback; admin review | Authenticated and private. Old /feedback links redirect to settings. Length/category validation, duplicate prevention and five-per-day cap. Admin category/status filters and Under Review/Planned/Resolved/Rejected statuses. |

## Migration and worker

Apply **20261231205241_complete_feature_update.sql**, then **20261231205840_ignore_numeric_dates_in_link_detection.sql**, after comparing existing migration history. The second migration keeps dates/version numbers as ordinary text. Accounts, posts, media, badges and settings are preserved; old posts default to published. New tables are in the private schema, RLS enabled, with no direct client grants. RPC identity comes from the JWT and is checked against a live Auth session. Internal helpers/workers are not client-executable. New lists use 13-row keyset pages (12 displayed). Reviews reference original posts rather than duplicating content.

Hosted pg_cron schedules one bounded SQL job, **cloudder-maintain-12**, every minute. It locks up to 20 due posts using SKIP LOCKED. Repeated ticks cannot republish the same post. Failures retry after five minutes, up to three attempts, then appear as Failed; editing resets the attempts. Suspended/deactivated/deleting authors are skipped. Overdue schedules resume after access returns. Trends refresh at most every 15 minutes. Security events expire after 30 days.

Verify the job and monitor runs:

    select jobname,schedule,active from cron.job where jobname='cloudder-maintain-12';
    select status,return_message,start_time from cron.job_run_details
    where jobid=(select jobid from cron.job where jobname='cloudder-maintain-12')
    order by start_time desc limit 10;

No additional Realtime table or client polling is introduced. Existing media, rate limits and notification mechanisms are reused. Scheduled mentions create in-app notifications; an unattended SQL tick is not a separate background push worker. Manual publication/moderation use request-triggered push dispatch. Android background push still needs the Firebase setup in **notifications.md**.

## AutoMod, domains and roles

Admins manage word/phrase filters in **AutoMod Settings** and DNS rules in **Link Domains**. Admins/moderators can review queued posts. Domain configuration, feedback/update-log editing and security events are admin-only. Existing blocked-domain settings and the domain manager share rules.

Every unapproved domain queues the entire post. A block rejects new submissions and prevents approving a currently blocked destination. Domain approval does not publish the backlog: review each original post. Every decision requires a reason and records reviewer/time. The author gets a notification. Body edits repeat the policy and reset the affected review. Comments/profile text must pass link/word checks before saving.

The backend extracts HTTP(S), www and bare-domain links, normalizes hostnames and validates every URL. Domain matches are exact unless Include subdomains is explicitly enabled. A hostname such as trusted.example.evil.org cannot match trusted.example. Userinfo, encoded authorities, unsafe schemes, backslashes, invalid ports/hosts and ambiguous Unicode domains are rejected. International hosts must use ASCII punycode; domain-manager input converts IDNs. Shorteners and redirects are never fetched or automatically trusted. Known shortener/tracker blocks are retained. Filtering is deterministic, without AI.

## Login email configuration

In-app alerts work now without an email service. Custom email delivery requires a verified Resend sender and these **server-only Supabase Edge secrets**, never Vite variables:

    LOGIN_ALERT_RESEND_API_KEY=YOUR_RESEND_API_KEY
    LOGIN_ALERT_FROM=Cloudder <security@YOUR_VERIFIED_DOMAIN>

Deploy the account Edge Function after configuring its secrets. This optional sender uses Resend HTTPS; Supabase Auth SMTP remains separate for confirmation/reset emails. No custom sender/key was provided, so login-email events are honestly marked **not_configured**, never claimed as sent.

The Edge Function validates the current Auth user/session and claims only that user's events through a service-only RPC. Recipient email comes from the verified Auth user, never the request. Event IDs are provider idempotency keys. Failures can retry on a later sign-in email request, at most three attempts within one day. To retry recent unconfigured events after configuring the sender:

    update private.security_events set email_status='pending'
    where email_status='not_configured' and created_at>now()-interval '1 day';

The next new sign-in triggers claim/send, or invoke the authenticated account function with an operation of **login_alert** to test immediately. Admin Security Events exposes delivery status. No arbitrary-recipient endpoint, secrets or tokens are stored in event records/log messages.

## Deployment and checks

1. Run npm ci, npm test, npm run build, npm run test:preview and npm run test:downloads.
2. Apply the new migration; verify cron and existing data counts.
3. Deploy the account function with its internal JWT/session checks. Gateway verify_jwt=false is intentional.
4. Push website source to the Vercel-connected main branch and verify deployed assets/status/Auth endpoints.
5. For the next Android build run npm run sync. Filesystem/Share are pinned to Capacitor 8; QR sharing uses cache with no broad storage permission. Real OAuth consent, a physical Android save sheet and Windows WebView2 file saving still need device checks before an app release.

Local PostgreSQL tests cover schedule limits/visibility/ownership, duplicate-safe cron/mentions, review permissions, domain bypasses, feedback privacy/deduplication, future update entries, deactivation/retention/reactivation, trend privacy and sign-in deduplication/bursts. Headless Brave drives React against disposable PostgreSQL, decodes/downloads the QR, tests account setup and following, scheduling/edit/publish, feedback, domains/moderation, update-log editing, deactivation/reactivation and narrow layouts. Existing OAuth, badges, moderation, sessions, notifications, signup-consent and deletion regressions remain. Email tests cover recipient validation, idempotency, configuration gates and failures. No test creates production accounts/posts.

## Account experience follow-up

Apply the account_setup_sessions_notices migration after the two migrations above. This is internal implementation documentation; the public update log is unchanged. Publishing a GitHub Release or editing public update entries requires explicit user approval.

Settings use a responsive section menu with dedicated Feedback. Home and Discover show separate post cards; the pinned marker and elevated pinned placement appear only on profiles, while posts still appear normally in chronological feeds. Verified remains beside the display name. The profile QR icon sits next to @username.

Warning notifications open a recipient-only notice with reason, issue date, moderation source, community guidelines and an acknowledgement button. New notices reference the original moderation event; legacy warnings fall back to their stored notice text. No staff identity is exposed. The /notifications?notice=UUID link also opens the notice directly.

Active Sessions groups live Auth sessions by a random installation UUID stored locally per browser/Windows/Android installation. It is not a fingerprint. Earlier sessions without that identifier are grouped by app/device label and explicitly labelled as possibly covering several devices. Revoking a group removes all of its real Auth sessions. Log out other devices retains the current installation, and ownership checks prevent cross-account revocation. Heartbeats keep their three-minute throttle.

Disposable database and Brave browser tests cover owner-only warning reads, both known and legacy session groups, genuine group revocation, separate installations with identical labels, persisted setup, following during setup, QR generation and placement, profile-only pins, and settings at 320 px. Production update-log contents and the published v1.1.4 downloads remain unchanged.

# Custom system notifications

Administrators can open **Admin → System Notifications**, or choose **Send notification** on an account in Admin → Users. Select one recipient from the bounded account search, or choose all active users, enter a title and plain-text body, then review the message before sending it. The recipient opens the complete message from Notifications.

Only an authenticated administrator with a live Auth session may send, resume or read outgoing message history. Moderators and ordinary accounts cannot use these APIs. Recipient details require ownership of the particular notification; public message IDs do not grant access. The reading view labels the source Cloudder team and never evaluates HTML from message text.

Delivery uses the existing account-notification category, unread state, notification preferences and push path. Disabled device alerts remain disabled. Android background push continues to require Firebase configuration. Suspended, deactivated and deleting accounts are excluded from new deliveries.

Broadcasts use 25-recipient keyset batches and keep a database cursor. A caller-owned request UUID, row lock and unique recipient/message index make retries idempotent. Accounts created after the message started are excluded. A paused or interrupted request can be resumed by its sender through history. The client keeps one history page and at most eight recipient-search results in memory; it never fetches the full user list.

The migration creates an API-only private message table and a reference on each notification. No production test messages are sent during deployment. Database tests cover authorization, inactive accounts, recipient privacy, retries, changed request bodies, grouped broadcasts and revoked sessions. Headless Brave tests cover preview, one/all delivery, safe plain-text rendering, notification reading and narrow layouts.

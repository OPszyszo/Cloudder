# Cloudder

- [Cloudder v1.1.5 implementation, security and testing](docs/feature-update-1.1.5.md)

Cloudder shares one React interface across the website, the Android Capacitor app, and the Windows C++/WebView2 app. Supabase provides authentication, private media, and PostgreSQL.

- [Download Windows and Android](https://cloudder.vercel.app/download)
- [Google sign-in setup](docs/google.md)
- [Discord sign-in setup](docs/discord.md)
- [Connect and disconnect accounts](docs/connected-accounts.md)
- [Windows build and Discord Rich Presence](windows/README.md)
- [Cloudder 1.1 social and privacy features](docs/social-privacy-1.1.md)
- [Cloudder 1.2 website features, moderation and deployment](docs/feature-update-1.2.md)
- [Browser, Windows, and Android notifications](docs/notifications.md)

## Website

Use Node.js 24. Install the locked dependencies, copy `.env.example` to `.env.local`, and configure the public Supabase URL and publishable key. Never put provider secrets, service role keys, or private signing keys into Vite variables.

```sh
npm ci
npm run dev
npm run build
```

The web source is at the repository root. In the existing Vercel project keep **Root Directory** at the root, use `npm ci`, build with `npm run build`, and publish `dist`. Preserve the project's environment variables. `vercel.json` supplies the standalone `/download` and `/status` routes and the application fallback.

## Downloads and connected accounts

`public/downloads/` contains the Windows installer, the Android APK, and `releases.json` with versions, sizes, and integrity metadata. Checksums are not shown on the download page. The Windows installer adds Start menu shortcuts, the callback protocol, and an uninstaller; it is unsigned. The Android APK is a development build signed with the existing debug key.

## Cloudder 1.1

Admins can delete non-admin accounts with server-side authorization and an explicit confirmation. Suspended accounts see a dedicated notice. Profiles offer compact badge menus and lightweight, cursor-paginated follower lists. Users can pin one post, follow hashtags, dismiss suggested users, filter hidden words, and inspect or revoke their actual Auth sessions. Home and Discover place followed hashtags and suggestions beside the feed on wide screens and below it on smaller screens. Session metadata writes are throttled to once per three minutes and stop while hidden.

Windows and Android also show deleted-account notices and check for newer stable GitHub Releases. Checks run at startup and at most hourly while the app runs (Android resumes checks in the foreground). A shared 15-minute server cache limits GitHub requests, and each release creates at most one notification per account. Version tags such as v1.2.0 are required.

Notifications have separate channel, category, and device controls. Installed Windows builds use native toasts and Supabase Realtime. Browser Web Push uses server-side VAPID configuration and retrieves its public key through the authenticated account function. Production VAPID is configured; each browser still needs permission and a device subscription. Android background push requires a Firebase project, client configuration, and a server-only service-account secret, which are not configured in the distributed Android build. In-app notifications remain available. See the [notification setup guide](docs/notifications.md).

**Settings → Account → Connected accounts** shows Google and Discord connections and supports linking and unlinking. It keeps at least one sign-in identity connected. Production **Allow manual linking** and callback URLs for the website, Windows, and Android were configured on December 31, 2026. For another project follow the [setup guide](docs/connected-accounts.md); committing `supabase/config.jsonc` does not apply hosted settings. Native sign-in starts inside the app, opens provider consent externally, then exchanges the callback code in the original app using its saved PKCE verifier. Version 1.1.1 also preserves Terms consent across form rerenders and opening the legal pages.

## Android

Use JDK 21 and Android SDK Platform 36. Set `JAVA_HOME` and `ANDROID_HOME`.

```powershell
npm run sync
./android/gradlew.bat -p android assembleDebug
```

The installable test build is `android/app/build/outputs/apk/debug/app-debug.apk`. The APK excludes the website's downloadable binaries. Before a production release, configure a private release keystore using `CLOUDDER_KEYSTORE`, `CLOUDDER_STORE_PASSWORD`, `CLOUDDER_KEY_ALIAS`, and `CLOUDDER_KEY_PASSWORD`, and build `assembleRelease`. Keep signing keys outside Git.

## Database

The existing Supabase project is `tcvvmrrxsmrsludqyfhj`. Do not reapply existing migrations by hand. Compare remote migration history before applying any new migrations, and deploy the account function with its internal authentication checks intact. See [Supabase documentation](supabase/README.md).

## Verification

```sh
npm test
npm run build
npm run test:downloads
npm run test:preview
npm run hosted
```

Database and browser tests use disposable local data. Hosted checks only read public status, provider availability, and unauthenticated rejection. Browser tests support `BROWSER_EXECUTABLE` for a local Brave executable or `BROWSER_CHANNEL` for an installed Playwright channel. Real Google/Discord consent and native return links still require a test account and the hosted redirect configuration.

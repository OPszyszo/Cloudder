# Cloudder

Cloudder shares one React interface across the website, the Android Capacitor app, and the Windows C++/WebView2 app. Supabase provides authentication, private media, and PostgreSQL.

- [Download Windows and Android](https://cloudder.vercel.app/download)
- [Google sign-in setup](docs/google.md)
- [Discord sign-in setup](docs/discord.md)
- [Connect and disconnect accounts](docs/connected-accounts.md)
- [Windows build and Discord Rich Presence](windows/README.md)

## Website

Use Node.js 24. Install the locked dependencies, copy `.env.example` to `.env.local`, and configure the public Supabase URL and publishable key. Never put provider secrets, service role keys, or private signing keys into Vite variables.

```sh
npm ci
npm run dev
npm run build
```

The web source is at the repository root. In the existing Vercel project keep **Root Directory** at the root, use `npm ci`, build with `npm run build`, and publish `dist`. Preserve the project's environment variables. `vercel.json` supplies the standalone `/download` and `/status` routes and the application fallback.

## Downloads and connected accounts

`public/downloads/` contains the Windows EXE, the Android APK, and `releases.json` with versions, sizes, and SHA-256 checksums. Windows is portable and unsigned. The Android APK is a development build signed with the existing debug key.

**Settings → Account → Connected accounts** shows Google and Discord connections and supports linking and unlinking. It keeps at least one sign-in identity connected. Configure **Allow manual linking** and the exact callback URLs in Supabase using the [setup guide](docs/connected-accounts.md). Enabling the providers alone does not enable manual linking. The production setting must be configured in Supabase; committing `supabase/config.jsonc` does not apply it to the hosted project.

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

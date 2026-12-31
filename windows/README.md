# Cloudder for Windows

The x64 app uses C++20 and Microsoft Edge WebView2 to display `https://cloudder.vercel.app/home`. The website supplies the shared Cloudder interface. WebView2 stores the desktop session in the user's local application data. OAuth consent opens in the system browser and returns through `cloudder://auth`.

The download is a per-user Windows installer: it adds Cloudder to Installed apps, creates a Start menu shortcut and optional desktop shortcut, registers the callback protocol, and provides an uninstaller. It does not require administrator rights. WebView2 Runtime must be present; if it is missing, the app offers Microsoft's official download page.

## Build

Install Visual Studio Build Tools with Desktop development with C++, CMake, the Windows SDK, and Inno Setup 6. From the repository root run:

```powershell
./windows/build.ps1 -Installer
```

The script downloads pinned WebView2 headers and the nlohmann/json header and verifies their checksums. The installer is `windows/build/installer/Cloudder-Setup-x64.exe`; the internal application binary is `windows/build/Release/Cloudder.exe`. Both are unsigned. Third-party notices are embedded in the executable and installed alongside it.

## Windows notifications

Closing the window with **X** keeps Cloudder running in the Windows notification area, including when activity notifications are disabled. It requests a system notification explaining how to reopen or quit. Click the Cloudder tray icon to reopen, or right-click it and choose **Exit** to stop the app completely. Starting Cloudder again also restores its existing window. The icon is restored if Explorer restarts; if the notification area is unavailable, the app stays visible.

After installing, use **Settings → Notifications → Enable on this device** to enable activity toasts independently of closing to the tray. Cloudder uses Windows.UI.Notifications with its registered AppUserModelID and protocol activation. New events arrive through Supabase Realtime, without notification polling. Windows notification settings and Do Not Disturb still apply to system notifications.

The installed EXE accepts `--test-notification` for a single native test notification; exit code 0 means Windows accepted the request. This does not prove that the operating system displayed a banner. Diagnostic API errors are written to the app's local notification-status.txt. Browser Web Push and Android FCM configuration are documented in [notifications](../docs/notifications.md).

## Discord Rich Presence

The standard build connects to the running Discord desktop app through local IPC, using Application ID `1588186640793477283`. It publishes Watching, the current app session's start time, and the **Download APP** button pointing to `https://cloudder.vercel.app/download`. The clock keeps the same start across reconnects and sharing toggles; restarting the app creates a new start. No Discord account token is used.

The window has no extra menu bar. Press **Alt + Space** or right-click its title bar for **Share activity on Discord**, Home, Downloads, third-party notices, and Exit. The notification-area menu also offers the sharing switch when the app is running there.

The Windows build includes CTest checks using an isolated named pipe and an invisible test window with a simulated notification-area API. Run `ctest --test-dir windows/build -C Release --output-on-failure` to check presence session timing and the real close/reopen/exit window handlers, including Explorer recovery and tray failure. These tests leave the real Discord client and tray untouched.

If an authorized Discord Social SDK C++ package is placed under `windows/sdk/discord_social_sdk`, CMake uses the supplied `discordpp.h` implementation instead. That build also needs its `discord_partner_sdk.dll` beside the EXE; distribute both files together. The SDK is not included in the repository.

See [account linking setup](../docs/connected-accounts.md) for the Supabase redirect allowlist.

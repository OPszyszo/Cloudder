# Cloudder for Windows

The portable x64 app uses C++20 and Microsoft Edge WebView2 to display `https://cloudder.vercel.app/home`. The website supplies the shared Cloudder interface. WebView2 stores the desktop session in the user's local application data. OAuth consent opens in the system browser and returns through `cloudder://auth`.

## Build

Install Visual Studio Build Tools with Desktop development with C++, CMake, and the Windows SDK. From the repository root run:

```powershell
./windows/build.ps1
```

The script downloads pinned WebView2 headers and the nlohmann/json header and verifies their checksums. The executable is `windows/build/Release/Cloudder.exe`. It is unsigned. Third-party notices are embedded in the executable.

## Discord Rich Presence

The standard build connects to the running Discord desktop app through local IPC, using Application ID `1588186640793477283`. It publishes Watching, start timestamp `1798723802`, and the **Download APP** button pointing to `https://cloudder.vercel.app/download`. No Discord account token is used. The Cloudder menu allows presence sharing to be disabled.

If an authorized Discord Social SDK C++ package is placed under `windows/sdk/discord_social_sdk`, CMake uses the supplied `discordpp.h` implementation instead. That build also needs its `discord_partner_sdk.dll` beside the EXE; distribute both files together. The SDK is not included in the repository.

See [account linking setup](../docs/connected-accounts.md) for the Supabase redirect allowlist.

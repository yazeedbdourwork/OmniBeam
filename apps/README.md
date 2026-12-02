# OmniBeam apps for Android and Windows

Both apps open omnibeam.site and **keep it running in the background**, so the device stays online and can receive
files and messages after you close the app. The website itself goes offline as soon as its tab is closed.

| | Android | Windows |
|---|---|---|
| Code | `apps/android` (Java, a WebView) | `apps/windows` (Electron) |
| Stays online by | a foreground service ("OmniBeam is online" notification), a wake lock, starting again after a restart | a tray icon next to the clock, starting with Windows (hidden), no slowing down in the background |
| Received files | Downloads/OmniBeam | Downloads\OmniBeam |
| Download | omnibeam.site/download/android (APK, not on Google Play) | omnibeam.site/download/windows |
| Updates | the app checks omnibeam.site/download/version.json once a day and offers the new APK | installs new versions by itself |
| Turn off | "Turn off" on the notification | tray icon, right-click, Quit |

The version of both is in `apps/version.json`. **To put out a new version, raise `version` there (and in
`apps/windows/package.json`) and `androidVersionCode` by 1.** The apps only load the website, so most changes to
OmniBeam need no new app version at all.

## How they are built

`.github/workflows/apps.yml` builds both on every pull request that changes `apps/` (the files are under the run's
**Artifacts**, to try them) and, on `main`, puts them on the GitHub release **apps-latest**. The site's
`/download/android`, `/download/windows` and `/download/version.json` point there (`APP_DOWNLOADS` in the server).

### Android signing key (once)

Android only installs an update that is signed with the same key as the app already on the phone, so the APK is
signed with the key made for OmniBeam on 2026-10-27 (in `omni\store\android\KEEP-SAFE` on the PC; never in GitHub).
Until the secrets below exist, the workflow builds a test APK only and does not publish it.

GitHub, the OmniBeam repo, **Settings, Secrets and variables, Actions, New repository secret**:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the .keystore file as text. In PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("<path to the .keystore>")) \| Set-Clipboard`, then paste |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password (in `signing-key-info.txt` next to it) |
| `ANDROID_KEY_ALIAS` | `omnibeam` |
| `ANDROID_KEY_PASSWORD` | the key password (often the same as the keystore password) |

Then **Actions, Apps, Run workflow** (or merge any change to `apps/`).

### Windows

The installer is not code-signed, so Windows SmartScreen says "Windows protected your PC" the first time: people
click **More info, Run anyway**. A code-signing certificate removes that (paid), or the same app can be sent to the
Microsoft Store, which signs it for free (electron-builder target `appx`).

## Try them on your own computer

- Windows: `cd apps/windows`, `npm install`, `npm start`
- Android: open `apps/android` in Android Studio and press Run, or `gradle -p apps/android assembleDebug`

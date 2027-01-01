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

## What else they do (1.2.0, 2026-12-04)

| | Android | Windows |
|---|---|---|
| Notifications | Reply (typed in the notification), Open chat, Open link, Save, Stop ringing (`Bridge.addAction`, `NotifReceiver`) | the same buttons (`toast` in main.js); Reply opens the chat ready to type |
| Quick ways in | quick-settings tiles "OmniBeam online" and "Send with OmniBeam" (`OnlineTile`, `SendTile`); long-press the icon: Send files, Scan a QR code, Ring a device (`res/xml/shortcuts.xml`) | right-click the taskbar button: Send files, Send a screenshot, Send what I copied, Scan a QR code, Ring a device (`jumpList`) |
| Home screen | widget with your paired devices, a green dot when online; tap one to send it files (`DevicesWidget`) | drop files on the OmniBeam desktop icon to send them |
| Files from elsewhere | Share menu; new screenshots go to the device chosen in Settings, Apps (`ScreenshotWatcher`, needs the photos permission) | right-click files in File Explorer: "Send with OmniBeam" (Windows 11: Show more options) and Send to, OmniBeam (`build/installer.nsh`) |
| Keyboard | | Ctrl+PrtSc sends a screenshot, Ctrl+Shift+PrtSc what was copied (turn off in the tray menu) |
| Progress | | on the taskbar button while files go or arrive |

The page's side of all of this is `AppBridge` in public/app.js (tests: tests/apps-1204.test.js).

**LocalSend (1.11.0, 2026-12-22, Windows, Mac and Linux):** in the ⋯ menu, LocalSend devices shows phones and computers with the [LocalSend](https://localsend.org) app on the same Wi‑Fi and sends files to them; when "Show this computer to LocalSend devices" is on, they can send files to this computer (each transfer asks first, files go to Downloads/OmniBeam). Protocol v2 over HTTPS on port 53317 with multicast 224.0.0.167 (`apps/windows/localsend.js`, tests: tests/localsend.test.js). It can't receive while the LocalSend app itself runs on the same computer, as both need the same port.

**1.12.0 (2027-01-02):** a **drop bubble** (tray menu, Drop bubble): a small round OmniBeam icon that stays on top; drop files or text on it to send them, click it to open OmniBeam, drag it anywhere, right-click to hide it. **Send with OmniBeam** in the right-click menu of Linux file managers (Nautilus/Files, Caja, Dolphin, Nemo; tray menu to turn off), **Open With > OmniBeam** on Mac and in the Microsoft Store app (Store apps can't add Explorer menus, so it is a file type association; the installer version keeps its Explorer menu and Send to). Received photos get the date they were taken. The Android app shows the phone's **recent calls** on a paired computer (asks for call history the first time) and saves photos with their date.

### Microsoft Store (Windows)

The workflow also builds a Store package (`.appx`, the run's **windows-store** download). It is the same app, signed
and updated by the Store, starting with Windows by itself (no "Start with Windows" in its menu, and no File Explorer
menu: that comes with the installer only). It is built with OmniBeam's Partner Center identity (Product management,
Product identity): `YAZEEDBDOUR.OmniBeam`, `CN=BB1477CC-310A-4726-8358-FCB8C4BE8D92`, `YAZEED BDOUR`. Repository
variables `MS_STORE_IDENTITY_NAME`, `MS_STORE_PUBLISHER`, `MS_STORE_PUBLISHER_NAME` override them if ever needed.

The workflow makes what Partner Center accepted on 2026-12-07: an `.appxbundle`, language `en` (the listing is
"English", not en-US) and minimum Windows 10.0.19041. The first Store upload was version 1.2.1.0 (repacked by hand), so
the next one needs apps version 1.2.2 or higher.

To publish: **Actions, Apps, Run workflow** (or use the latest run on `main`), download **windows-store** and upload
the `.appxbundle` as a new submission of the existing OmniBeam listing (Store ID 9PLR2PMX3SQZ), removing the old website-only
packages (1.0.1). The Store version must be higher than the last one, so bump `apps/version.json` and
`apps/windows/package.json` before each new submission.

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
click **More info, Run anyway**. A code-signing certificate removes that (paid), or install it from the Microsoft Store
(above), which signs it for free.

## Try them on your own computer

- Windows: `cd apps/windows`, `npm install`, `npm start`
- Android: open `apps/android` in Android Studio and press Run, or `gradle -p apps/android assembleDebug`

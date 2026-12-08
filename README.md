# LAN Sync Notes

A Windows desktop app and native Android app for a personal notes app (title, Markdown description, profile image) that synchronises over a trusted LAN. Notes can be created, edited and deleted on either device; a manual sync, triggered from either side, reconciles both devices' notes. The Electron main process hosts the HTTP/WebSocket server; there is no cloud or external service.

## Requirements

- Node.js 22+ and npm for the desktop
- Android Studio with Android SDK Platform 35 and Build Tools for Android
- Java 17+ for Gradle (Android Studio's bundled JDK is suitable)

## Start the desktop

From the repository root, install the npm workspace dependencies once:

```powershell
npm install
```

Then start the Electron desktop app:

```powershell
npm run dev
```

The development command runs Vite and Electron and starts the LAN HTTP/WebSocket server on port `47831`. `better-sqlite3` uses a platform prebuilt binary. The database is created in Electron's user data directory. To run checks and unit tests:

```powershell
npm test
npm run build
```

To use another port, set `LAN_SYNC_PORT` before starting Electron, for example:

```powershell
$env:LAN_SYNC_PORT = "47832"
npm run dev
```

To permit phone-to-PC connections, allow the desktop app or the selected TCP port on Windows Firewall for **Private networks only**. Do not disable the firewall or create router port forwarding.

## Build and run Android

Open the `android/` directory in Android Studio, let Gradle sync, select an emulator or USB-connected device, and press **Run**. Enable USB debugging for a physical device. Android Studio must use JDK 17 or newer.

The Gradle wrapper is included. From the `android/` directory, with JDK 17+ selected (`JAVA_HOME` pointed at it) and an `Android/Sdk` installation available, you can also build from the command line:

```powershell
.\gradlew.bat assembleDebug
.\gradlew.bat installDebug
```

## Pair and synchronise

1. Start the desktop app. It shows private IPv4 addresses and the local server state.
2. Choose **Gerar código de pareamento** on the desktop.
3. On Android, enter one of the displayed PC IPv4 addresses, port `47831`, and the six-digit code. Select **Conectar**.
4. Once paired, the Android app saves its device credential locally. Future connections use the saved credential; the code is only needed for first pairing.
5. Create, edit or delete notes on either device — each note has a title, a Markdown description and an optional profile image, which is automatically resized and compressed before it is stored. On desktop, creating or editing a note opens a dedicated page with a live, side-by-side Markdown preview; on Android, opening a note shows a read-only rendered view first, with an **Editar** button to switch to editing, and links in the Markdown are clickable and open in the browser. Notes can optionally be filed under a category (a named folder with one of a fixed set of icons); categories are listed alongside notes and, on either device, tapping one filters the view to just its notes, with a way back to the full list.
6. Use **Sincronizar** / **Sincronizar com Android**, on whichever device you just changed something on. The other device merges the notes it receives, note by note; if the same note changed on both sides since the last sync, the most recently edited version wins. The next sync (from either device) reconciles everything, including deletions.

## Network and security notes

- Keep both devices on the same trusted LAN. PC Ethernet and phone Wi-Fi work if the network permits communication between clients.
- The Android client accepts only RFC 1918 private IPv4 addresses. Guest Wi-Fi or client isolation may block the connection.
- The prototype uses `ws://` without TLS. Pairing credentials and note contents (titles, Markdown descriptions, and images) are not encrypted; do not store sensitive data in a note.
- Android permits cleartext only in this app, and the client validates the entered address as a private IPv4 before connecting.
- The desktop server's HTTP health check is `http://<pc-ip>:47831/health`; the WebSocket endpoint is `ws://<pc-ip>:47831/ws`.
- There is no field-level merge: a conflicting edit to the same note on both devices between syncs is resolved by timestamp, and the older edit is discarded. See `shared/protocol/protocol.md` for the full merge rule.

# Android app

The Android wrapper uses Capacitor. Building it locally requires Android Studio, Android SDK Platform 36, and JDK 21. The app ID remains `com.ibrahimbosra.asaar`, and the minimum Android version remains API 26 (Android 8.0).

## Debug build

```powershell
npm ci
npm run android:sync
cd android
.\gradlew.bat assembleDebug
```

## Signed release APK

Use one long-lived keystore for every release. Do not commit the keystore or put its passwords in project files. Back it up securely; if it is lost, future releases cannot update installations signed with it.

If you do not already have the keystore that signed the release you are updating, create one in a private location outside the repository. With JDK 21 installed, run this in PowerShell and follow the prompts to set the keystore and key passwords:

```powershell
$signingDir = Join-Path $env:USERPROFILE 'Documents\AndroidSigning'
New-Item -ItemType Directory -Force $signingDir | Out-Null
keytool -genkeypair -v -keystore "$signingDir\asaar-upload-key.jks" -keyalg RSA -keysize 4096 -validity 10000 -alias asaar
```

Never regenerate this key for later builds. Keep an encrypted backup in a separate secure location.

### GitHub Actions secrets

In the repository, open **Settings > Secrets and variables > Actions > New repository secret** and add:

- `ANDROID_KEYSTORE_BASE64` — base64 encoding of the `.jks` file.
- `ANDROID_KEYSTORE_PASSWORD` — keystore password.
- `ANDROID_KEY_ALIAS` — key alias (for the example above, `asaar`).
- `ANDROID_KEY_PASSWORD` — password for that key.

To copy the encoded keystore into the clipboard on Windows without printing it in the terminal:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$signingDir\asaar-upload-key.jks")) | Set-Clipboard
```

Paste it directly into the `ANDROID_KEYSTORE_BASE64` secret and clear the clipboard afterward. Do not send the keystore or its encoded contents in chat or commit them. The workflow decodes it under the runner's temporary directory, signs the APK, and removes the temporary file; only the APK is uploaded as the `asaar-release-apk` artifact.

On pushes to `main` or `fix/**`, or when manually started from **Actions > Build Android app > Run workflow**, the workflow creates a signed Release APK. It intentionally fails with a message naming missing variables/secrets if signing data has not been configured. Pull requests continue to build and upload a Debug APK and do not require signing secrets.

For a local release, set these environment variables in the build shell before running Gradle: `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. Then run:

```powershell
npm ci
npm run android:sync
cd android
.\gradlew.bat assembleRelease
```

The APK is written to `android\app\build\outputs\apk\release\app-release.apk`.

### Updating an installed app

The application ID is unchanged. Android permits an in-place update only when the installed APK and the new APK have the same signing certificate and the new version code is higher. The previous Debug build is normally signed with Android's debug certificate, which differs from this release key; in that case, uninstall the Debug app before installing the Release APK (uninstalling may remove its local data). If an earlier Release APK exists, use the exact same keystore and key that signed it. A local build defaults to version code 2; CI uses its increasing workflow run number to assign version codes.

Google Play Protect warnings depend on Google Play's reputation and app-distribution checks. A stable signing key, consistent app identity, and trustworthy distribution can help establish continuity, but no change can guarantee that a warning will disappear.

## Offline viewing

The Android app stores previously loaded product and category data in Firestore's persistent cache and an app-local fallback cache associated with the signed-in account. Sign in and open the relevant data while online at least once before relying on offline viewing. The app shows a status banner and blocks cloud-data changes until it has reconnected and synchronized; local display preferences may still be changed on that device. A fresh installation, first sign-in, or data never loaded on this device still requires an internet connection. Product images hosted externally may not be available offline. Cached data is stored locally, is not a separate backup, and may be removed if the app's data is cleared; protect access to the device.

### Offline invoice exports

While connected, each device reserves a unique range of 1,000 offline invoice numbers using a Firestore transaction. When the app cannot confirm a server connection, it uses the reserved range and exports invoices as usual with numbers such as `OFF-00001`; this counter is separate from the regular online invoice counter. A device must connect and finish loading its account once to reserve its range. If its range runs out while offline, it must reconnect before exporting another invoice rather than risk a duplicate number.

Issued offline numbers and their local issue times are queued on the device and synced to `users/{ownerId}/offlineInvoiceNumbers/{OFF-number}` after Firestore reconnects. Invoice contents and customer details are not synced, and the printed `OFF-...` number is never changed. Keep the app's local data intact until pending numbers have synced. Firestore security rules must permit the signed-in account to create these owner-scoped number records; if not, the app reports the sync problem and retains the queue for retry.

## Firestore account ownership

The app stores each account's data under that Firebase Authentication user's UID. `firestore.rules` restricts access to documents whose `userId` matches `request.auth.uid`; the email address is used only to sign in. Publish these rules in Firebase Console (or deploy them from the project) for the restriction to take effect. Existing data under the former shared user ID is not deleted or copied; accounts with a different UID will no longer see it.

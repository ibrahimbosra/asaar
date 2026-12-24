# Android app

The Android wrapper uses Capacitor. Building it locally requires Android Studio, Android SDK Platform 37, and JDK 21.

```powershell
npm ci
npm run android:sync
npm run android:open
```

In Android Studio, build a debug APK from **Build > Build Bundle(s) / APK(s) > Build APK(s)**. The `Build Android app` GitHub Actions workflow also builds a debug APK; download the `asaar-debug-apk` artifact from a successful run.

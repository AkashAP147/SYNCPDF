# SYNCPDF Setup & Deployment Guide (Windows + VS Code)

This guide covers setting up Firebase, Google Cloud OAuth 2.0, the Next.js desktop website (`web/`), and the Flutter Android application (`mobile/`) on **Windows** using **VS Code** (without using Android Studio as your primary IDE).

---

## 1. Firebase & Google Cloud Setup (Required Credentials)

1. **Create a Firebase Project**:
   - Go to [Firebase Console](https://console.firebase.google.com/) and create a project (e.g., `syncpdf-prod`).
   - Enable **Authentication → Sign-in method → Google**.
   - Enable **Realtime Database** (start in locked mode, then deploy `firebase/database.rules.json`).

2. **Deploy Database Security Rules**:
   In PowerShell from `d:\COMMERCIAL\SYNCPDF\firebase`:
   ```powershell
   firebase login
   firebase use --add
   firebase deploy --only database
   ```

3. **Enable Google Drive API & OAuth 2.0**:
   - Open [Google Cloud Console](https://console.cloud.google.com/) for the same Firebase project.
   - Go to **APIs & Services → Library** and enable **Google Drive API**.
   - Go to **APIs & Services → OAuth consent screen**:
     - Add scopes: `email`, `profile`, and `https://www.googleapis.com/auth/drive.readonly`.
     - Add your Google account as a Test User while in Testing mode.
   - Go to **APIs & Services → Credentials**:
     - **Web application OAuth client**:
       - Authorized JavaScript origins: `http://localhost:3000`
       - Authorized redirect URIs: `http://localhost:3000/api/auth/google/callback`
       - Copy `Client ID` and `Client Secret` into `web/.env.local`.

---

## 2. Desktop Website Setup (`web/`)

1. Copy `web/.env.example` to `web/.env.local`:
   ```powershell
   Copy-Item d:\COMMERCIAL\SYNCPDF\web\.env.example d:\COMMERCIAL\SYNCPDF\web\.env.local
   ```
2. Fill in your Firebase Web App config (`NEXT_PUBLIC_FIREBASE_*`) and `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
3. Install & run locally (PowerShell in `d:\COMMERCIAL\SYNCPDF\web`):
   ```powershell
   pnpm install
   pnpm run dev
   ```
4. Open `http://localhost:3000`.
5. Production build:
   ```powershell
   pnpm run build
   pnpm run start
   ```

---

## 3. Flutter & Android Setup on Windows (VS Code, No Android Studio IDE)

### Step 1: Install Flutter SDK
1. Download the Flutter Windows SDK zip from https://docs.flutter.dev/get-started/install/windows/mobile.
2. Extract it to `C:\src\flutter` (avoid paths with spaces or `Program Files`).

### Step 2: Add Flutter to Windows `PATH`
Run in PowerShell (Current User `PATH`):
```powershell
$currentPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($currentPath -notlike "*C:\src\flutter\bin*") {
  [Environment]::SetEnvironmentVariable("Path", "$currentPath;C:\src\flutter\bin", "User")
}
```
Restart VS Code / PowerShell and verify:
```powershell
flutter --version
```

### Step 3: Install VS Code Extensions
Run in PowerShell:
```powershell
code --install-extension Dart-Code.dart-code
code --install-extension Dart-Code.flutter
```

### Step 4: Install Android SDK & Platform Tools (Command-Line Only)
Your system already has `%LOCALAPPDATA%\Android\Sdk`. To ensure `platform-tools`, `cmdline-tools`, and `build-tools` are installed without opening Android Studio IDE:
```powershell
$sdkRoot = "$env:LOCALAPPDATA\Android\Sdk"
$sdkmanager = "$sdkRoot\cmdline-tools\latest\bin\sdkmanager.bat"
& $sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"
```
(If `cmdline-tools\latest` is not present, download "Command line tools only" from https://developer.android.com/studio#command-line-tools-only and extract to `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest`.)

### Step 5: Configure Android Licenses
Run in PowerShell:
```powershell
flutter doctor --android-licenses
```
Accept all licenses by typing `y`.

### Step 6: Run `flutter doctor`
```powershell
flutter doctor -v
```
Ensure **Flutter**, **Android toolchain**, **Connected device** (or emulator), and **VS Code** show checkmarks.

### Step 7: Connect Firebase to Android (`mobile/`)
1. In Firebase Console → **Project Settings → Add App → Android**:
   - Package name: `com.syncpdf.mobile` (or match your `applicationId` in `mobile/android/app/build.gradle.kts`).
   - Add your debug SHA-1 fingerprint:
     ```powershell
     keytool -list -v -keystore "$env:USERPROFILE\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
     ```
2. Download `google-services.json` and place it at:
   `d:\COMMERCIAL\SYNCPDF\mobile\android\app\google-services.json`

### Step 8: Initialize Android Gradle Wrapper & Run on Physical Phone
1. Enable **Developer Options → USB Debugging** on your Android phone and connect via USB.
2. Verify device detection:
   ```powershell
   adb devices
   ```
3. Generate Android platform scaffolding around the existing `mobile/lib` and `AndroidManifest.xml`, install packages, and run:
   ```powershell
   cd d:\COMMERCIAL\SYNCPDF\mobile
   flutter create --platforms=android --org com.syncpdf .
   flutter pub get
   flutter run
   ```
   > **Note**: Ensure `minSdk = 23` in `mobile/android/app/build.gradle.kts` (or `build.gradle`) and `com.google.gms.google-services` plugin is applied.

### Step 9: Build a Release APK
```powershell
cd d:\COMMERCIAL\SYNCPDF\mobile
flutter build apk --release
```
The signed/release APK will be output at:
`d:\COMMERCIAL\SYNCPDF\mobile\build\app\outputs\flutter-apk\app-release.apk`

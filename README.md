# ScanTruthAI

**Know what's in it, and what it means for *you*.** ScanTruthAI scans the ingredient label on food, supplements and medicines and tells you whether the product suits your own health: your conditions, allergies and medications. Your medical reports are read and masked on your device before anything is sent to the cloud.

It runs on **Web (Chrome)**, **Android** and **iOS** from one shared Firebase backend, and uses **Firebase AI Logic hybrid inference**: each task runs on the on-device or the cloud model depending on what it needs and what the user prefers.

- **Try it:** https://scantruthai.web.app
- **Demo video:** https://www.youtube.com/watch?v=t1SGNDtFGhU
- Built for **#BuildHybridAI 2026**

---

## The problem

Ingredient labels are long, small, full of codes like "INS 322", and they don't know who's reading them. "Contains sugar" means something different to a person with diabetes, and "whey powder" matters to someone who is lactose intolerant. Generic health scores ignore your conditions, and asking a cloud chatbot means sending your medical history to a server.

## What ScanTruthAI does

1. **Builds your health context privately.** Upload a medical report (PDF or photo) or type a health note. The text is read and personal details (names, IDs, phone numbers, addresses) are masked **on your device**. You see exactly what will be sent and approve it first. Only then is the masked text sent to Gemini 3.5 Flash-Lite to extract conditions, allergies, medications and dietary restrictions.
2. **Scans a product label.** Point the camera at the ingredients panel. ScanTruthAI reads the ingredient list and ignores the nutrition table, allergen statements and other packaging text.
3. **Gives a personal verdict.** Each ingredient is checked against your profile. You get a 0–100 safety score, a verdict ("Good match for you", "Use with care", "Avoid"), a per-ingredient breakdown and serving guidance.
4. **Remembers.** Signed-in users get their profile and scan history synced across all three apps. Guests can use everything for the session without an account.

## Hybrid AI: each task on the right model

Every platform uses Firebase AI Logic with an on-device model and Gemini 3.5 Flash-Lite in the cloud (`gemini-3.5-flash-lite`). There is no single "on-device first" or "cloud first" rule: each task is routed by what it needs (privacy or reasoning power) and by the user's choice.

| | On-device model | Cloud model |
|---|---|---|
| **Web (Chrome)** | Gemini Nano (Chrome Prompt API) via Firebase AI Logic | Gemini 3.5 Flash-Lite via Firebase AI Logic |
| **Android** | Gemini Nano via Firebase AI Logic (`firebase-ai-ondevice`) | Gemini 3.5 Flash-Lite via Firebase AI Logic |
| **iOS** | Apple Foundation Models via Firebase AI Logic | Gemini 3.5 Flash-Lite via Firebase AI Logic |

How each task is routed:

| Task | Where it runs |
|---|---|
| **Masking personal details** in medical reports and health notes | Always on the device, never the cloud. The on-device model finds free-form names and identifiers where it's available, and a rule-based filter always runs, so masking works on every device. Nothing is sent until you approve the masked text. |
| **Checking health items you type in** (conditions, allergies, medications) | The on-device model first, so the entry stays private. The cloud model only when no on-device model is available. |
| **Extracting your health profile** | The cloud model, and only for the masked text you approved. |
| **Ingredient analysis** | Your choice. **Auto** uses the cloud model for the best analysis and switches to the on-device model if the cloud is unreachable, rate-limited or blocked. **Gemini Flash** and **On-device** run only that model. |
| **Reading labels (web)** | Gemini 3.5 Flash-Lite reads the photo. Offline, OCR runs in the browser and Gemini Nano (where available) picks out the ingredients. |

Every result names the model that produced it, and any switch to the on-device model is shown to the user. The app never silently shows a guessed result.

## Text recognition (OCR)

| | Ingredient labels | Medical reports |
|---|---|---|
| **Web** | Gemini 3.5 Flash-Lite reads the photo directly. Offline or when the cloud fails: PaddleOCR in the browser (with automatic straightening of tilted photos), then Gemini Nano or a rule-based parser picks out the ingredients. Tesseract.js is the last resort. | 100% on-device: the PDF's own text layer first, PaddleOCR for scanned pages and photos, Tesseract.js as the last resort. PaddleOCR's model files are served from this site, never a third-party server. |
| **Android** | ML Kit text recognition (on-device) | ML Kit on every PDF page, on-device |
| **iOS** | Apple Vision (on-device) | Apple Vision, on-device |

## Privacy and security

- Medical documents are read on the device. Only masked text the user has approved reaches the cloud.
- **Firebase App Check** protects every Firebase AI Logic call: reCAPTCHA Enterprise on the web, Play Integrity on Android release builds, and debug providers for development builds.
- **Firestore security rules** limit every document to its owner (`request.auth.uid == userId`) and validate the shape of each write. The rules have their own test suite.
- Guests can clear their session health context at any time. On Android, signing out also wipes the local Firestore cache so the next account can't read it.
- No API keys or Firebase config files are committed to this repository.

## Features

- Camera scanning or photo upload for labels, plus typed ingredients
- Personal safety score with verdict, health factors, ingredient breakdown and serving guidance
- My Health: known conditions, allergies, medications and dietary needs, added by hand (checked by AI) or extracted from reports and notes
- On-device privacy review sheet before anything leaves the device
- Scan history with saved results, synced across Web, Android and iOS
- Google sign-in, or guest mode with a session-only profile
- Weekly scan digest notification (optional)
- Same design and the same Firestore data model on all three platforms

## Shared Firestore data model

All three apps read and write the same documents, so a scan saved on Android appears on the web and on iOS.

```
users/{uid}/medicalProfile/current     merged health profile
users/{uid}/medicalReports/{id}        structured results of approved reports
users/{uid}/healthNotes/{id}           structured results of approved typed notes
users/{uid}/scanHistory/{id}           saved ingredient scans
```

## Tech stack

| | Stack |
|---|---|
| **Web** | React 19, TypeScript, Vite, Firebase JS SDK (AI Logic, Auth, Firestore, App Check), pdf.js, PaddleOCR (`ppu-paddle-ocr` + ONNX Runtime Web), Tesseract.js. Hosted on Firebase Hosting. |
| **Android** | Kotlin, Jetpack Compose (Material 3), Firebase AI Logic with `firebase-ai-ondevice`, Auth (Credential Manager), Firestore, App Check, CameraX, ML Kit text recognition, WorkManager |
| **iOS** | Swift, SwiftUI, Firebase AI Logic, Apple Foundation Models, Auth, Firestore, App Check, Vision |
| **Backend** | Firebase Authentication, Cloud Firestore, Firebase AI Logic (Gemini Developer API), App Check |

## Repository layout

```
web/        React web app (Firebase Hosting)
android/    Android app, Firestore rules and the rules test suite
iOS/        SwiftUI iOS app
```

## Run it yourself

You need your own Firebase project. Firebase config files are not committed, so each app needs yours.

### 1. Firebase project

1. Create a Firebase project and enable:
   - **Firebase AI Logic** with the **Gemini Developer API**
   - **Authentication** with the **Google** sign-in provider
   - **Cloud Firestore**
   - **App Check** (Firebase AI Logic requires it)
2. Deploy the Firestore rules and indexes from `android/`:
   ```bash
   cd android
   firebase deploy --only firestore --project <your-project-id>
   ```

### 2. Web

Requirements: Node.js 20.19+ or 22.12+. Gemini Nano needs desktop Chrome with the built-in AI model; other browsers use the cloud model.

1. Register a web app in your Firebase project. In `web/src/firebase.ts`, replace the values in `firebaseConfig` with your project's (everything except the API key).
2. Copy `web/.env.example` to `web/.env` and fill in your values:
   - `VITE_FIREBASE_API_KEY`: your Firebase web API key
   - `VITE_RECAPTCHA_SITE_KEY`: a reCAPTCHA Enterprise site key registered for App Check. App Check (and so Firebase AI Logic) is only turned on when this is set.
   - `VITE_APPCHECK_DEBUG_TOKEN` (optional, local development only): an App Check debug token you registered
3. Run it:
   ```bash
   cd web
   npm install
   npm run dev          # http://localhost:8443
   ```
   In development the app uses an App Check debug token. If you leave `VITE_APPCHECK_DEBUG_TOKEN` empty, the browser console prints one: register it in Firebase Console → App Check → Apps → Manage debug tokens.
4. Deploy (optional): set your project in `web/.firebaserc`, then run `firebase deploy --only hosting` from `web/`.

### 3. Android

Requirements: Android Studio (or JDK 17+ and the Android SDK), and a device or emulator on Android 8.0 (API 26) or later. Gemini Nano runs only on supported phones; elsewhere the app uses the cloud model.

1. Register an Android app with package name `com.scantruth.ai`. Add your debug **SHA-1 and SHA-256** fingerprints (needed for Google sign-in):
   ```bash
   cd android
   ./gradlew :app:signingReport
   ```
2. Download `google-services.json` into `android/app/`.
3. Build and install:
   ```bash
   ./gradlew :app:installDebug
   ```
4. Debug builds use the App Check debug provider. Open the app once, find the debug token in Logcat (`DebugAppCheckProvider`), and register it in Firebase Console → App Check → Apps → Manage debug tokens.
5. Tests:
   ```bash
   ./gradlew testDebugUnitTest
   ```

### 4. iOS

Requirements: Xcode 27 and an iPhone on iOS 27.2 or later. Apple Foundation Models need a device with Apple Intelligence enabled; elsewhere the app uses the cloud model.

1. Register an iOS app with bundle ID `com.scantruth.ai`, download `GoogleService-Info.plist` and add it to the `ScanTruthAI` target.
2. In `iOS/ScanTruthAI/Info.plist`, replace the URL scheme under `CFBundleURLSchemes` with the `REVERSED_CLIENT_ID` from your `GoogleService-Info.plist` (needed for Google sign-in).
3. Open `iOS/ScanTruthAI.xcodeproj`. Swift Package Manager fetches the Firebase iOS SDK.
4. Debug builds use the App Check debug provider. Set the `FIRAAppCheckDebugToken` environment variable in your scheme to a token you registered in Firebase Console, or copy the token the app prints on first launch and register it. The shared scheme is git-ignored so tokens are never committed.
5. Build and run on your device.

## Testing notes for judges

- **Web:** open https://scantruthai.web.app in Chrome. No setup is needed; sign in with any Google account, or use guest mode.
- **Try:**
  - **Scan:** upload or photograph an ingredient label.
  - **My Health:** upload a medical report (PDF or photo), or type a note such as "I have type 2 diabetes and I'm allergic to peanuts", review the masked text and approve it. Then scan a label again and see the verdict change.
  - **Offline:** scan one label while online first; this loads the on-device OCR. Then, without reloading the page, turn off the network and scan another label. The ingredient list is read on your device, and the note under it says "Read on this device". Offline analysis needs Gemini Nano in desktop Chrome; on other devices the app says the cloud AI could not be reached.
- **Android and iOS** are shown in the demo video. Debug builds use App Check debug tokens registered for our own test devices.

## Built during #BuildHybridAI

This project was created during the submission period (first commit on Nov 15, 2026).

AI tools we used while building it:

- **Antigravity**
- **Gemini**
- **Claude**
- **Figma**
- **FreeBuff**

Third-party open source libraries are listed in the tech stack above and in each platform's dependency files.

## License

[Apache License 2.0](LICENSE)

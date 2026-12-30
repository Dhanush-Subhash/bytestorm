# ByteStorm Android app

This is a native Android Studio shell around the live ByteStorm website. The WebView has no browser address, search, or navigation toolbar. Android system bars are hidden while the app is open. A small orange circular indicator appears in the upper right while a page is loading.

## Open in Android Studio

1. Choose **File → Open** and select this `android` folder.
2. Let Gradle sync. If Android Studio asks for an SDK, install Android SDK Platform 36 and Build Tools 36 or newer.
3. Run the `app` configuration on a phone or emulator.
4. To create an APK, use **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

The start URL is set in `app/src/main/java/com/vjec/bytestorm/MainActivity.java` to `https://bytestorm-kohl.vercel.app/`.

The app requires network access and keeps team login state in the WebView’s local storage. Back navigates through pages inside the site; pressing Back at the home page exits the app.

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Not in git (android/README.md). Without it everything works except signing in, which the DCA reminder needs.
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")

android {
    namespace = "folio.app"
    compileSdk = 37
    defaultConfig {
        // Registered in Firebase and in assetlinks.json: never change it.
        applicationId = "io.github.nattapatkatun_cmd.folio"
        minSdk = 33
        targetSdk = 36
        // Raise both to release: .github/workflows/android.yml does the rest.
        versionCode = 7
        versionName = "0.7"
    }
    buildFeatures { compose = true }
    testOptions { unitTests.isIncludeAndroidResources = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.compose.material3:material3:1.5.0")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
    implementation("androidx.work:work-runtime-ktx:2.12.0")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.1")
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation("androidx.work:work-testing:2.12.0")
    testImplementation("androidx.test:core-ktx:1.7.0")
}

// Screenshots: android/app/build/screens
tasks.withType<Test>().configureEach { systemProperty("robolectric.graphicsMode", "NATIVE") }

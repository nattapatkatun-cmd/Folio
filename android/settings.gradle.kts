pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
    plugins {
        id("com.android.application") version "9.5.3"
        id("com.google.gms.google-services") version "4.6.0"
        id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
    }
}
dependencyResolutionManagement { repositories { google(); mavenCentral() } }

rootProject.name = "folio-android"
include(":app")

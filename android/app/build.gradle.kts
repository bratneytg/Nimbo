plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.bratney.nimbo"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bratney.nimbo"
        minSdk = 29
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        // URL por defecto del servidor (se puede cambiar dentro de la app)
        buildConfigField("String", "DEFAULT_SERVER", "\"${project.findProperty("nimboServer") ?: ""}\"")
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

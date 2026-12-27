package com.tfassbender.aiagentnotifier

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions

class NotifierApp : Application() {
    /** Also runs when a push starts the app, before Firebase handles it. */
    override fun onCreate() {
        super.onCreate()
        startFirebase()
    }

    /** Returns false if Firebase already runs with an older configuration. The app has to restart then. */
    fun startFirebase(): Boolean {
        val config = Store(this).config ?: return true
        if (FirebaseApp.getApps(this).isNotEmpty()) return false
        FirebaseApp.initializeApp(
            this,
            FirebaseOptions.Builder()
                .setProjectId(config.projectId)
                .setApplicationId(config.appId)
                .setApiKey(config.apiKey)
                .setGcmSenderId(config.senderId)
                .build(),
        )
        return true
    }
}

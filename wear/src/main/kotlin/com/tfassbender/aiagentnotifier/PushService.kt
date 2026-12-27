package com.tfassbender.aiagentnotifier

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class PushService : FirebaseMessagingService() {

    /** Called on app start and whenever the ID changes. */
    override fun onRegistered(installationId: String) = RegistrationWorker.start(this)

    override fun onMessageReceived(message: RemoteMessage) {
        if (Store(this).switches.allow(message.data["event"])) {
            Notifications.show(this, Alert.from(message.data))
        }
    }
}

package com.tfassbender.aiagentnotifier

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class PushService : FirebaseMessagingService() {

    override fun onNewToken(token: String) = DeliveryLog(this).saveToken(token)

    override fun onMessageReceived(message: RemoteMessage) {
        val receivedAt = System.currentTimeMillis()
        val data = message.data
        Notifications.show(
            context = this,
            title = if (data["event"] == "question") "Question" else "Done",
            text = listOfNotNull(data["project"], data["message"]).joinToString(": "),
        )
        DeliveryLog(this).addReceived(data["id"] ?: "unknown", receivedAt, message.sentTime, message.priority)
    }
}

package com.tfassbender.aiagentnotifier

import android.content.Context
import java.io.File
import java.text.DateFormat
import java.util.Date

/**
 * Files for the delivery test, read by scripts/delivery-test.mjs over adb.
 * Replaced by pairing with the relay in step 3.
 */
class DeliveryLog(context: Context) {
    private val tokenFile = File(context.filesDir, "token.txt")
    private val receivedFile = File(context.filesDir, "received.csv")

    fun saveToken(token: String) = tokenFile.writeText(token)

    /** One line per push: id, time received, time FCM accepted it, delivered priority (1 = high). */
    fun addReceived(id: String, receivedAt: Long, fcmSentAt: Long, priority: Int) =
        receivedFile.appendText("$id,$receivedAt,$fcmSentAt,$priority\n")

    fun receivedCount(): Int = lines().size

    /** The newest pushes first, e.g. "17:02:53 (+1 s)": time received and delay since FCM accepted it. */
    fun latest(count: Int): List<String> = lines().takeLast(count).reversed().map { line ->
        val (_, receivedAt, fcmSentAt) = line.split(",")
        val time = DateFormat.getTimeInstance(DateFormat.MEDIUM).format(Date(receivedAt.toLong()))
        "$time (+${(receivedAt.toLong() - fcmSentAt.toLong()) / 1000} s)"
    }

    private fun lines(): List<String> = if (receivedFile.exists()) receivedFile.readLines() else emptyList()
}

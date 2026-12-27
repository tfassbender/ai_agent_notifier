package com.tfassbender.aiagentnotifier

import java.net.URI
import java.util.Base64
import org.json.JSONObject

/**
 * The user's own relay and Firebase project. Not part of the APK, which is the same for everyone:
 * scripts/install-watch.mjs sends it to the app over adb.
 */
data class Config(
    val relay: String,
    val projectId: String,
    val appId: String,
    val apiKey: String,
    val senderId: String,
) {
    val relayHost: String get() = URI(relay).host

    fun toJson(): String = JSONObject()
        .put("relay", relay)
        .put("projectId", projectId)
        .put("appId", appId)
        .put("apiKey", apiKey)
        .put("senderId", senderId)
        .toString()

    companion object {
        fun fromJson(json: String): Config = JSONObject(json).run {
            Config(
                relay = getString("relay").trimEnd('/'),
                projectId = getString("projectId"),
                appId = getString("appId"),
                apiKey = getString("apiKey"),
                senderId = getString("senderId"),
            )
        }

        /** Reads what the script sent. Null if it is not usable. */
        fun decode(base64: String, allowHttp: Boolean = false): Config? = try {
            fromJson(Base64.getUrlDecoder().decode(base64).decodeToString()).takeIf {
                val uri = URI(it.relay)
                !uri.host.isNullOrEmpty() && (uri.scheme == "https" || allowHttp && uri.scheme == "http")
            }
        } catch (_: Exception) { // not Base64, not JSON, a missing field or an invalid address
            null
        }
    }
}

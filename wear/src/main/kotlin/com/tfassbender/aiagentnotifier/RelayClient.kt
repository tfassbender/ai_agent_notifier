package com.tfassbender.aiagentnotifier

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONException
import org.json.JSONObject

class RelayException(val status: Int) : IOException("The relay answered with $status")

/** The relay's endpoints for the watch, see doc/architecture.md. All calls block. */
class RelayClient(private val baseUrl: String = BuildConfig.RELAY_URL) {
    class Registration(val secret: String, val code: PairingCode)

    fun register(fid: String): Registration = call("POST", "/register", body = JSONObject().put("fid", fid)) {
        Registration(it.getString("secret"), it.pairingCode())
    }

    fun pairedPcs(secret: String): Int = call("GET", "/register", secret) { it.getInt("pcs") }

    fun newCode(secret: String): PairingCode = call("POST", "/code", secret) { it.pairingCode() }

    fun replaceFid(secret: String, fid: String) =
        call("PUT", "/fid", secret, JSONObject().put("fid", fid)) {}

    fun unregister(secret: String) = call("DELETE", "/register", secret) {}

    private fun JSONObject.pairingCode() = PairingCode(getString("code"), getLong("expiresAt"))

    private fun <T> call(
        method: String,
        path: String,
        secret: String? = null,
        body: JSONObject? = null,
        read: (JSONObject) -> T,
    ): T {
        val connection = URL(baseUrl + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            if (secret != null) connection.setRequestProperty("Authorization", "Bearer $secret")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = connection.responseCode
            if (status !in 200..299) throw RelayException(status)
            val answer = connection.inputStream.bufferedReader().use { it.readText() }
            return read(if (answer.isEmpty()) JSONObject() else JSONObject(answer))
        } catch (e: JSONException) {
            // E.g. the login page of a public Wi-Fi.
            throw IOException("Unexpected answer from the relay", e)
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        const val TIMEOUT_MS = 15_000
    }
}

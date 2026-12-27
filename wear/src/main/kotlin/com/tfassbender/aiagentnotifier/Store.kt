package com.tfassbender.aiagentnotifier

import android.content.Context
import androidx.core.content.edit

data class PairingCode(val code: String, val expiresAt: Long) {
    fun isValid(now: Long = System.currentTimeMillis()) = now < expiresAt
}

/** Everything the app remembers. Excluded from backups, because the secret belongs to this watch. */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("app", Context.MODE_PRIVATE)

    var switches: Switches
        get() = Switches(
            all = prefs.getBoolean("all", true),
            done = prefs.getBoolean("done", true),
            question = prefs.getBoolean("question", true),
        )
        set(value) = prefs.edit {
            putBoolean("all", value.all)
            putBoolean("done", value.done)
            putBoolean("question", value.question)
        }

    /** Null until the app was set up from the PC. A new one needs a new registration; the switches are kept. */
    var config: Config?
        get() = prefs.getString("config", null)?.let(Config::fromJson)
        set(value) {
            clearRegistration()
            // Written at once, because the app may restart right after this.
            prefs.edit(commit = true) { putString("config", value?.toJson()) }
        }

    /** Proves to the relay that a request comes from this watch. Null until registered. */
    val secret: String? get() = prefs.getString("secret", null)

    /** The Firebase installation ID the relay knows. */
    var sentFid: String?
        get() = prefs.getString("sentFid", null)
        set(value) = prefs.edit { putString("sentFid", value) }

    /** Last known number of paired PCs. */
    var pcs: Int
        get() = prefs.getInt("pcs", 0)
        set(value) = prefs.edit { putInt("pcs", value) }

    var code: PairingCode?
        get() = prefs.getString("code", null)?.let { PairingCode(it, prefs.getLong("codeExpiresAt", 0)) }
        set(value) = prefs.edit {
            putString("code", value?.code)
            putLong("codeExpiresAt", value?.expiresAt ?: 0)
        }

    fun saveRegistration(secret: String, fid: String) = prefs.edit {
        putString("secret", secret)
        putString("sentFid", fid)
        putInt("pcs", 0)
    }

    /** Keeps the switches. */
    fun clearRegistration() = prefs.edit {
        listOf("secret", "sentFid", "pcs", "code", "codeExpiresAt").forEach(::remove)
    }
}

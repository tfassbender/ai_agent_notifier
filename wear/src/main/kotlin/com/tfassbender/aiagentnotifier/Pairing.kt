package com.tfassbender.aiagentnotifier

import android.content.Context
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

/** Keeps the watch registered at the relay. Only usable after the app was set up. Results are in [Store]; failures are thrown. */
class Pairing(context: Context) {
    private val store = Store(context)
    private val relay by lazy { RelayClient(checkNotNull(store.config).relay) }

    /** Registers the watch if needed, otherwise updates the installation ID and the number of PCs. */
    suspend fun refresh() = exclusive {
        FirebaseMessaging.getInstance().register().await()
        val fid = installationId()
        try {
            val secret = store.secret ?: return@exclusive register(fid)
            sendFid(secret, fid)
            store.pcs = relay.pairedPcs(secret)
        } catch (e: RelayException) {
            if (e.status != UNKNOWN_SECRET) throw e
            // The relay deletes watches that were not paired within a day.
            store.clearRegistration()
            register(fid)
        }
    }

    suspend fun newCode() = exclusive {
        store.code = relay.newCode(checkNotNull(store.secret))
    }

    /** Checks whether a PC has used the code. */
    suspend fun updatePcs() = exclusive {
        store.pcs = relay.pairedPcs(checkNotNull(store.secret))
    }

    /** Removes all PCs and starts again with a new code. */
    suspend fun unpair() = exclusive {
        try {
            store.secret?.let(relay::unregister)
        } catch (e: RelayException) {
            if (e.status != UNKNOWN_SECRET) throw e
        }
        store.clearRegistration()
        register(installationId())
    }

    /** Called in the background after Firebase has reported an installation ID. */
    suspend fun updateFid() = exclusive {
        store.secret?.let { sendFid(it, installationId()) }
    }

    private fun register(fid: String) {
        val registration = relay.register(fid)
        store.saveRegistration(registration.secret, fid)
        store.code = registration.code
    }

    private fun sendFid(secret: String, fid: String) {
        if (store.sentFid == fid) return
        relay.replaceFid(secret, fid)
        store.sentFid = fid
    }

    private suspend fun installationId(): String = FirebaseInstallations.getInstance().id.await()

    private suspend fun <T> exclusive(block: suspend () -> T): T =
        withContext(Dispatchers.IO) { mutex.withLock { block() } }

    private companion object {
        const val UNKNOWN_SECRET = 401

        /** App and background work must not register at the same time. */
        val mutex = Mutex()
    }
}

package com.tfassbender.aiagentnotifier

import android.app.Application
import android.content.ComponentName
import android.content.Intent
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class UiState(
    val configured: Boolean,
    val switches: Switches,
    val pcs: Int,
    val code: PairingCode?,
    /** The code is shown although a PC is paired already. */
    val addingPc: Boolean = false,
    val busy: Boolean = false,
    val failed: Boolean = false,
    /** Sent by the PC, waiting for the user's confirmation. */
    val offeredConfig: Config? = null,
) {
    val showsCode get() = pcs == 0 || addingPc
}

class MainViewModel(app: Application) : AndroidViewModel(app) {
    private val store = Store(app)
    private var pairing = Pairing(app)
    private val _state = MutableStateFlow(UiState(store.config != null, store.switches, store.pcs, store.code))
    val state: StateFlow<UiState> = _state.asStateFlow()

    /** Other apps could send a configuration too, so the user has to confirm it. */
    fun offerConfig(config: Config) {
        if (config != store.config) _state.update { it.copy(offeredConfig = config) }
    }

    fun declineConfig() = _state.update { it.copy(offeredConfig = null) }

    fun acceptConfig() {
        store.config = _state.value.offeredConfig ?: return
        val app = getApplication<NotifierApp>()
        if (!app.startFirebase()) {
            app.startActivity(Intent.makeRestartActivityTask(ComponentName(app, MainActivity::class.java)))
            Runtime.getRuntime().exit(0)
        }
        pairing = Pairing(app)
        _state.value = UiState(configured = true, store.switches, store.pcs, store.code)
        refresh()
    }

    /** When the app is opened. */
    fun refresh() = run {
        pairing.refresh()
        if (store.pcs == 0 && store.code?.isValid() != true) pairing.newCode()
    }

    fun newCode() = run {
        // Not registered yet, if the watch was offline until now.
        if (store.secret == null) pairing.refresh() else pairing.newCode()
    }

    fun addPc() {
        _state.update { it.copy(addingPc = true, code = null) }
        newCode()
    }

    fun closeCode() = _state.update { it.copy(addingPc = false) }

    fun unpair() = run { pairing.unpair() }

    /** Called regularly while a code is shown. Failures are ignored, the next call follows soon. */
    suspend fun checkPaired() {
        if (store.secret == null || _state.value.busy) return
        val before = store.pcs
        try {
            pairing.updatePcs()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return
        }
        _state.update { it.copy(pcs = store.pcs, addingPc = it.addingPc && store.pcs <= before) }
    }

    fun setSwitches(switches: Switches) {
        store.switches = switches
        _state.update { it.copy(switches = switches) }
    }

    private fun run(action: suspend () -> Unit) {
        if (_state.value.busy || !_state.value.configured) return
        _state.update { it.copy(busy = true, failed = false) }
        viewModelScope.launch {
            val failed = try {
                action()
                false
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) { // no connection, relay or Firebase not reachable
                true
            }
            _state.update { it.copy(busy = false, failed = failed, pcs = store.pcs, code = store.code) }
        }
    }
}

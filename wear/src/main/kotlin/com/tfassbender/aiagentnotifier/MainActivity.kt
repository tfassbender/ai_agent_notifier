package com.tfassbender.aiagentnotifier

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle

class MainActivity : ComponentActivity() {
    private val viewModel by viewModels<MainViewModel>()
    private var notificationsAllowed by mutableStateOf(true)

    private val askPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        notificationsAllowed = Notifications.allowed(this)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) readConfig(intent)
        setContent {
            val state by viewModel.state.collectAsStateWithLifecycle()
            // Not before the setup: the system's question would cover the one about the relay.
            LaunchedEffect(state.configured) {
                if (state.configured && savedInstanceState == null) requestPermission()
            }
            App(state, viewModel, notificationsAllowed, ::openNotificationSettings)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readConfig(intent)
    }

    private fun requestPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifications.allowed(this)) {
            askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    /** Sent by scripts/install-watch.mjs. */
    private fun readConfig(intent: Intent) {
        val encoded = intent.getStringExtra("config") ?: return
        Config.decode(encoded, allowHttp = BuildConfig.DEBUG)?.let(viewModel::offerConfig)
    }

    override fun onResume() {
        super.onResume()
        notificationsAllowed = Notifications.allowed(this)
        viewModel.refresh()
    }

    private fun openNotificationSettings() = startActivity(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
    )
}

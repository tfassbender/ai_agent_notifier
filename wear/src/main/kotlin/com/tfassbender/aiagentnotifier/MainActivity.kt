package com.tfassbender.aiagentnotifier

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.google.firebase.messaging.FirebaseMessaging

/** Status screen for the delivery test. */
class MainActivity : ComponentActivity() {
    private var allowed by mutableStateOf(false)
    private var connection by mutableStateOf("Connecting to Firebase...")
    private var received by mutableIntStateOf(0)
    private var latest by mutableStateOf(emptyList<String>())

    private val askPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { refresh() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Notifications.allowed(this)) {
            askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            connection = if (task.isSuccessful) {
                DeliveryLog(this).saveToken(task.result)
                "Ready"
            } else {
                "No connection to Firebase: ${task.exception?.message}"
            }
        }
        setContent {
            MaterialTheme {
                AppScaffold {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(connection, textAlign = TextAlign.Center)
                        Text(
                            if (allowed) "Notifications on" else "Notifications are not allowed",
                            textAlign = TextAlign.Center,
                        )
                        Text("Received: $received")
                        latest.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun refresh() {
        allowed = Notifications.allowed(this)
        val log = DeliveryLog(this)
        received = log.receivedCount()
        latest = log.latest(3)
    }
}

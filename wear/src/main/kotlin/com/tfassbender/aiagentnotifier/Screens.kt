package com.tfassbender.aiagentnotifier

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material3.AlertDialog
import androidx.wear.compose.material3.AlertDialogDefaults
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.SwitchButton
import androidx.wear.compose.material3.Text
import java.util.Date
import kotlinx.coroutines.delay

@Composable
fun App(state: UiState, viewModel: MainViewModel, notificationsAllowed: Boolean, openSettings: () -> Unit) {
    MaterialTheme(colorScheme = OrangeColors) {
        AppScaffold {
            if (!state.configured) {
                SetupScreen()
            } else if (state.showsCode) {
                CodeScreen(state, viewModel, notificationsAllowed, openSettings)
            } else {
                SettingsScreen(state, viewModel, notificationsAllowed, openSettings)
            }
            ConfigQuestion(state.offeredConfig, viewModel)
        }
    }
}

@Composable
private fun SetupScreen() = List {
    item { Title(stringResource(R.string.setup_title)) }
    item { Note(stringResource(R.string.setup_text)) }
}

@Composable
private fun ConfigQuestion(config: Config?, viewModel: MainViewModel) = AlertDialog(
    visible = config != null,
    onDismissRequest = viewModel::declineConfig,
    title = { Text(stringResource(R.string.config_question), textAlign = TextAlign.Center) },
    text = { Text(config?.relayHost.orEmpty(), textAlign = TextAlign.Center) },
    confirmButton = { AlertDialogDefaults.ConfirmButton(onClick = viewModel::acceptConfig) },
    dismissButton = { AlertDialogDefaults.DismissButton(onClick = viewModel::declineConfig) },
)

@Composable
private fun CodeScreen(
    state: UiState,
    viewModel: MainViewModel,
    notificationsAllowed: Boolean,
    openSettings: () -> Unit,
) {
    BackHandler(enabled = state.addingPc, onBack = viewModel::closeCode)

    var valid by remember(state.code) { mutableStateOf(state.code?.isValid() == true) }
    LaunchedEffect(state.code) {
        while (valid) {
            delay(CHECK_INTERVAL_MS)
            valid = state.code?.isValid() == true
            viewModel.checkPaired()
        }
    }
    if (valid) KeepScreenOn()

    List {
        item { Title(stringResource(R.string.pair_title)) }
        val code = state.code
        when {
            code != null && valid -> {
                item {
                    Text(
                        "${code.code.take(4)}-${code.code.drop(4)}",
                        style = MaterialTheme.typography.displaySmall,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                    )
                }
                item { Note(stringResource(R.string.pair_hint, formatTime(code.expiresAt))) }
            }
            state.busy -> item { Note(stringResource(R.string.loading)) }
            !state.failed -> item { Note(stringResource(R.string.code_expired)) }
        }
        if (state.failed) item { Note(stringResource(R.string.no_connection)) }
        permissionHint(notificationsAllowed, openSettings)
        item {
            Action(
                stringResource(if (state.failed) R.string.try_again else R.string.new_code),
                enabled = !state.busy,
                onClick = viewModel::newCode,
            )
        }
    }
}

@Composable
private fun SettingsScreen(
    state: UiState,
    viewModel: MainViewModel,
    notificationsAllowed: Boolean,
    openSettings: () -> Unit,
) {
    var confirmUnpair by remember { mutableStateOf(false) }
    val switches = state.switches

    List {
        item { Title(stringResource(R.string.app_name)) }
        permissionHint(notificationsAllowed, openSettings)
        item {
            Switch(stringResource(R.string.switch_all), switches.all) { viewModel.setSwitches(switches.copy(all = it)) }
        }
        item {
            Switch(stringResource(R.string.switch_done), switches.done, enabled = switches.all) {
                viewModel.setSwitches(switches.copy(done = it))
            }
        }
        item {
            Switch(stringResource(R.string.switch_question), switches.question, enabled = switches.all) {
                viewModel.setSwitches(switches.copy(question = it))
            }
        }
        item { Note(pluralStringResource(R.plurals.paired_pcs, state.pcs, state.pcs)) }
        if (state.failed) item { Note(stringResource(R.string.no_connection)) }
        item { Action(stringResource(R.string.add_pc), enabled = !state.busy, onClick = viewModel::addPc) }
        item { Action(stringResource(R.string.unpair), enabled = !state.busy) { confirmUnpair = true } }
    }

    AlertDialog(
        visible = confirmUnpair,
        onDismissRequest = { confirmUnpair = false },
        title = { Text(stringResource(R.string.unpair_question), textAlign = TextAlign.Center) },
        text = { Text(stringResource(R.string.unpair_text), textAlign = TextAlign.Center) },
        confirmButton = {
            AlertDialogDefaults.ConfirmButton(onClick = {
                confirmUnpair = false
                viewModel.unpair()
            })
        },
        dismissButton = { AlertDialogDefaults.DismissButton(onClick = { confirmUnpair = false }) },
    )
}

@Composable
private fun List(content: ScalingLazyListScope.() -> Unit) {
    val listState = rememberScalingLazyListState()
    ScreenScaffold(scrollState = listState) { padding ->
        ScalingLazyColumn(
            Modifier.fillMaxSize(),
            state = listState,
            autoCentering = null,
            contentPadding = padding,
            content = content,
        )
    }
}

private fun ScalingLazyListScope.permissionHint(allowed: Boolean, openSettings: () -> Unit) {
    if (allowed) return
    item {
        Button(
            onClick = openSettings,
            modifier = Modifier.fillMaxWidth(),
            label = { Text(stringResource(R.string.not_allowed)) },
            secondaryLabel = { Text(stringResource(R.string.open_settings)) },
        )
    }
}

@Composable
private fun Title(text: String) =
    Text(text, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)

@Composable
private fun Note(text: String) = Text(
    text,
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    textAlign = TextAlign.Center,
)

@Composable
private fun Action(text: String, enabled: Boolean, onClick: () -> Unit) =
    FilledTonalButton(onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxWidth(), label = { Text(text) })

@Composable
private fun Switch(text: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) =
    SwitchButton(
        checked = checked,
        onCheckedChange = onChange,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(text) },
    )

/** Time to type the code on the PC. Ends when the code expires. */
@Composable
private fun KeepScreenOn() {
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
}

@Composable
private fun formatTime(time: Long): String =
    android.text.format.DateFormat.getTimeFormat(LocalContext.current).format(Date(time))

/** The relay allows 20 requests per minute. */
private const val CHECK_INTERVAL_MS = 5_000L

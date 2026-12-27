package com.tfassbender.aiagentnotifier

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.io.IOException

/** Tells the relay about a changed Firebase installation ID, also if the watch is offline at first. */
class RegistrationWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = try {
        if (Store(applicationContext).config != null) Pairing(applicationContext).updateFid()
        Result.success()
    } catch (e: RelayException) {
        // An unknown secret does not get better; opening the app registers the watch again.
        if (e.status in 400..499 && e.status != 429) Result.failure() else Result.retry()
    } catch (_: IOException) {
        Result.retry()
    }

    companion object {
        fun start(context: Context) {
            val request = OneTimeWorkRequestBuilder<RegistrationWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("registration", ExistingWorkPolicy.REPLACE, request)
        }
    }
}

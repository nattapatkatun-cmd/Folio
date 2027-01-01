package folio.app

import android.app.Application
import android.content.Context
import android.provider.MediaStore
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout

class FolioApp : Application() {
    val photos by lazy { Photos(this) }
    val portfolio by lazy { Portfolio(this) }
    val updates by lazy { Updates(this) }
    val updateError = MutableStateFlow<String?>(null)
    /** Why the reminders could not be read last time, for the settings screen. */
    val cloudError = MutableStateFlow<String?>(null)
    private val one = Mutex()

    /** False when the app was built without google-services.json. */
    val configured get() = FirebaseApp.getApps(this).isNotEmpty()
    val account get() = if (configured) FirebaseAuth.getInstance().currentUser else null

    /** `remind`: also of those found before, whose notification may be gone, e.g. after a restart of the phone. */
    fun lookForBills(remind: Boolean = false) {
        val found = photos.scan()
        if (found > 0 || remind && photos.waiting().isNotEmpty()) Notices(this).bills(photos.waiting().size, quiet = found == 0)
    }

    /** The reminders and the widget. False when it should be tried again later. */
    suspend fun refresh(): Boolean = one.withLock {
        portfolio.arm()   // first, for the rest may fail, and a restart of the phone forgets it
        val read = account == null || attempt("cloud") {
            portfolio.readCloud(FirestoreCloud)
            if (Notices(this).allowed()) {
                Notices(this).dca(portfolio.due(), portfolio.today())
                portfolio.dueBills().forEach { Notices(this).due(it, portfolio.today()) }
            }
        }.also { cloudError.value = it }.let { it == null || it == DENIED }   // trying again does not help when denied
        val counted = !PortfolioWidget.placed(this) || attempt("sheet") { check(portfolio.readTotals()) { "no holdings" } } == null
        PortfolioWidget.redraw(this)
        read && counted
    }

    /** Null, or what went wrong. */
    private suspend fun attempt(what: String, block: suspend () -> Unit): String? = try {
        withTimeout(60_000) { block() }
        null
    } catch (e: TimeoutCancellationException) {
        "เชื่อมต่อไม่ได้ เช็กอินเทอร์เน็ต"
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w("Folio", "$what: ${e.javaClass.simpleName}")   // not the message: it may hold the address with the key
        if ("PERMISSION_DENIED" in e.message.orEmpty()) DENIED else "อ่านข้อมูลไม่สำเร็จ: ${e.message}"
    }

    private companion object { const val DENIED = "บัญชีนี้ไม่ได้รับอนุญาตให้อ่านข้อมูล Folio" }
}

object Work {
    private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** On every opening. WorkManager remembers it, also after a restart of the phone. */
    fun start(context: Context) {
        val work = PeriodicWorkRequestBuilder<HourlyWorker>(1, TimeUnit.HOURS).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("hourly", ExistingPeriodicWorkPolicy.UPDATE, work)
    }

    /** Expedited, or a sleeping phone would run it hours later. */
    fun now(context: Context) = refresh(context) { setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST) }
    fun soon(context: Context, minutes: Long) = refresh(context, "soon") { setInitialDelay(minutes, TimeUnit.MINUTES) }
    private fun refresh(context: Context, name: String = "refresh", how: androidx.work.OneTimeWorkRequest.Builder.() -> Unit) {
        val work = OneTimeWorkRequestBuilder<RefreshWorker>().setConstraints(connected).apply(how).build()
        WorkManager.getInstance(context).enqueueUniqueWork(name, ExistingWorkPolicy.REPLACE, work)
    }

    /**
     * Android starts this when a photo is added. It works once, so each run sets up the next one
     * under the other of two names: replacing its own name would cancel the run itself.
     */
    fun watchPhotos(context: Context, name: String = NAMES[0]) {
        val photo = Constraints.Builder()
            .addContentUriTrigger(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true)
            .setTriggerContentUpdateDelay(3, TimeUnit.SECONDS)
            .setTriggerContentMaxDelay(30, TimeUnit.SECONDS)
            .build()
        val work = OneTimeWorkRequestBuilder<PhotoWorker>().setConstraints(photo).addTag(name).build()
        WorkManager.getInstance(context).enqueueUniqueWork(name, ExistingWorkPolicy.REPLACE, work)
    }

    /** On every opening of Folio: a phone that saves battery may hold the photo trigger back for hours. */
    fun look(context: Context) {
        val work = OneTimeWorkRequestBuilder<LookWorker>().setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST).build()
        WorkManager.getInstance(context).enqueueUniqueWork("look", ExistingWorkPolicy.REPLACE, work)
    }

    fun other(tags: Set<String>) = NAMES.first { it !in tags }
    fun stopPhotos(context: Context) = NAMES.forEach { WorkManager.getInstance(context).cancelUniqueWork(it) }
    val NAMES = listOf("photos-a", "photos-b")
}

class PhotoWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as FolioApp
        if (app.photos.picked().isEmpty()) return Result.success()
        Work.watchPhotos(app, Work.other(tags))   // before the look, so that nothing falls in between
        app.lookForBills()
        return Result.success()
    }
}

class LookWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as FolioApp
        if (app.photos.picked().isEmpty()) return Result.success()
        val blind = app.photos.access() != Access.ALL
        Notices(app).blind(blind)
        if (blind) return Result.success()
        Work.stopPhotos(app)   // one watch, not one under each name
        Work.watchPhotos(app)
        app.lookForBills(remind = true)
        return Result.success()
    }
}

/** Also finds what the photo trigger missed, e.g. after the phone had put the app to sleep. */
class HourlyWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val app = applicationContext as FolioApp
        if (app.photos.picked().isNotEmpty()) {
            val waiting = Work.NAMES.any { name -> WorkManager.getInstance(app).getWorkInfosForUniqueWork(name).get().any { !it.state.isFinished } }
            if (!waiting) Work.watchPhotos(app)
            app.lookForBills()
        }
        if (online(app)) {
            app.updates.look(every = 12 * 60 * 60 * 1000L)?.let { if (app.updates.isNews(it)) Notices(app).update(it.name) }
            app.refresh()   // the next hour is soon enough to try again
        } else app.portfolio.arm()
        return Result.success()
    }
}

class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork() = if ((applicationContext as FolioApp).refresh() || runAttemptCount >= 3) Result.success() else Result.retry()
}

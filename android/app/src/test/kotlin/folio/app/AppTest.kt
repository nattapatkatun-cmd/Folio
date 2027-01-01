package folio.app

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.content.ComponentName
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.MatrixCursor
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore.Images.Media
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.compose.setContent
import androidx.browser.trusted.TrustedWebActivityIntentBuilder.EXTRA_SHARE_DATA
import androidx.core.content.ContextCompat
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity
import com.google.androidbrowserhelper.trusted.SharingUtils
import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowContentResolver
import org.robolectric.shadows.ShadowNetworkCapabilities

/** The phone's photos. Answers only what Photos asks. */
class FakePhotos : ContentProvider() {
    data class Row(val id: Long, val album: String, val name: String, val added: Long)
    val rows = ArrayList<Row>()
    lateinit var file: File
    val gone = HashSet<Long>()
    override fun onCreate() = true
    override fun query(uri: Uri, columns: Array<String>?, where: String?, args: Array<String>?, sort: String?) = MatrixCursor(columns!!).also { c ->
        rows.filter { where == null || it.added >= args!![0].toLong() }.forEach { r ->
            c.addRow(columns.map { when (it) { Media._ID -> r.id; Media.BUCKET_ID -> r.album; Media.BUCKET_DISPLAY_NAME -> r.name; else -> r.added } })
        }
    }
    override fun getType(uri: Uri) = "image/png"
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (uri.lastPathSegment?.toLongOrNull() in gone) throw java.io.FileNotFoundException()
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }
    override fun insert(uri: Uri, v: ContentValues?) = null
    override fun delete(uri: Uri, s: String?, a: Array<String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
}

open class FakeCloud : Cloud {
    override suspend fun dca() = emptyList<Pair<String, Map<String, Any?>>>()
    override suspend fun sheet(): Pair<String?, String?> = null to null
    override suspend fun subscriptions() = emptyList<Map<String, Any?>>()
    override suspend fun cards() = emptyMap<String, Any?>()
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34, 36], qualifiers = "w411dp-h900dp-xhdpi")
class AppTest {
    private lateinit var app: FolioApp
    private lateinit var gallery: FakePhotos
    private var now = 1_800_000_000_000L
    private val photos by lazy { Photos(app) { now } }

    @Before fun set() {
        app = ApplicationProvider.getApplicationContext()
        WorkManagerTestInitHelper.initializeTestWorkManager(app)
        gallery = Robolectric.setupContentProvider(FakePhotos::class.java, "media")
        gallery.file = File(app.cacheDir, "p.png").apply { writeText("picture") }
        ShadowContentResolver.registerProviderInternal("media", gallery)
    }
    private fun allow(vararg p: String) = shadowOf(app as Application).grantPermissions(*p)
    private fun add(id: Long, album: String = "k", at: Long = now) = gallery.rows.add(FakePhotos.Row(id, album, if (album == "k") "K PLUS" else "Camera", at / 1000))

    @Test fun aNewSlipIsFoundOnceAndOldOnesNever() {
        allow(Manifest.permission.READ_MEDIA_IMAGES)
        add(1, at = now - 60_000)
        photos.pick("k", "K PLUS", true)
        now += 5000
        add(2); add(3, "camera")
        assertEquals(1, photos.scan())
        assertEquals(0, photos.scan())
        now += 5000; add(4)
        photos.scan()
        assertEquals(listOf(2L, 4L), photos.waiting())
        photos.handled(listOf(2), sent = true)
        photos.scan()
        assertEquals(listOf(4L), photos.waiting())
        assertEquals(listOf(2L), photos.lastSent())
    }

    @Test fun nothingWithoutFullAccess() {
        allow(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        photos.pick("k", "K PLUS", true); add(2)
        assertEquals(Access.SOME, photos.access())
        assertEquals(0, photos.scan())
    }

    @Test fun likelyAlbumsComeFirst() {
        add(1, "camera"); add(2, "camera"); add(3, "k")
        assertEquals(listOf("K PLUS", "Camera"), photos.albums().map { it.name })
    }

    @Test fun photosReachFolioAsAShare() {
        val copies = photos.copies(listOf(7, 8))
        assertEquals(2, copies.size)
        copies.forEach { assertEquals("${app.packageName}.files", it.authority); assertTrue(it.lastPathSegment!!.endsWith(".png")) }
        // Those of the photo picker. Here, because FileProvider keeps the folder of the first test that uses it.
        val picked = photos.copiesOf(listOf(Uri.parse("content://media/picker/0/com.x/media/7"), Uri.parse("content://media/picker/0/com.x/media/8"), Uri.parse("content://none/9")))
        assertEquals(2, picked.toSet().size)
        val shared = SharingUtils.retrieveShareDataFromIntent(FolioActivity.share(app, copies))!!
        assertEquals(copies, shared.uris)
        // The browser helper drops them unless the activity vouches for them.
        FolioActivity.markSetupSeen(app)
        val folio = Robolectric.buildActivity(FolioActivity::class.java, FolioActivity.share(app, copies)).get()
        val trusted = FolioActivity::class.java.getDeclaredMethod("isTrustedContentUri", Uri::class.java).apply { isAccessible = true }
        assertEquals(true, trusted.invoke(folio, copies[0]))
        // Chrome drops photos that are not in the ClipData too. Started as TrustedWebActivityIntent does.
        ContextCompat.startActivity(folio, Intent(Intent.ACTION_VIEW).putExtra(EXTRA_SHARE_DATA, shared.toBundle()), null)
        val sent = shadowOf(folio).nextStartedActivity
        assertEquals(copies, List(sent.clipData!!.itemCount) { sent.clipData!!.getItemAt(it).uri })
        assertTrue(sent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        // Deleted photos do not hide the one after them.
        allow(Manifest.permission.READ_MEDIA_IMAGES)
        photos.pick("k", "K PLUS", true)
        (101L..111L).forEach { add(it) }
        photos.scan()
        gallery.gone += 101L..110L
        val (ids, left) = photos.next()
        assertEquals(listOf(111L), ids)
        assertEquals(1, left.size)
        assertEquals(listOf(111L), photos.waiting())
    }

    @Test fun theShareTargetIsThatOfTheWebApp() {
        val site = "https://nattapatkatun-cmd.github.io"
        val web = JSONObject(File("../../manifest.json").readText()).getJSONObject("share_target")
        val target = SharingUtils.parseShareTargetJson(app.getString(R.string.share_target))
        assertEquals(site + web.getString("action"), target.action)
        assertEquals(web.getString("method"), target.method)
        assertEquals(web.getString("enctype"), target.encodingType)
        val files = web.getJSONObject("params").getJSONArray("files").getJSONObject(0)
        assertEquals(files.getString("name"), target.params.files!!.single().name)
        assertEquals(listOf(files.getJSONArray("accept").getString(0)), target.params.files!!.single().acceptedTypes)
    }

    @Test fun everyPageIsKnownToTheWebApp() {
        val web = File("../../js/bill.js").readText().substringAfter("const FOLIO_LINKS").substringBefore("\n};")
        val sources = File("src/main").walk().filter { it.extension in listOf("kt", "xml") }.joinToString("\n") { it.readText() }
        val pages = Regex("""(?:FolioActivity\.at\([^,]+, "|open\(context, \d+, "|#go=)([\w-]+)""").findAll(sources).map { it.groupValues[1] }.toSet()
        assertEquals(setOf("overview", "dca", "bills", "bill-add", "cards", "recur"), pages)
        pages.forEach { assertTrue(it, Regex("""^\s*'?$it'?:""", RegexOption.MULTILINE).containsMatchIn(web)) }
    }

    @Test fun theNextWatchIsSetUpUnderTheOtherName() = runBlocking {
        allow(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.POST_NOTIFICATIONS)
        app.photos.pick("k", "K PLUS", true)
        add(5, at = System.currentTimeMillis() + 1000)
        TestListenableWorkerBuilder<PhotoWorker>(app).setTags(listOf("photos-a")).build().doWork()
        assertEquals(WorkInfo.State.ENQUEUED, WorkManager.getInstance(app).getWorkInfosForUniqueWork("photos-b").get().single().state)
        assertEquals(1, app.photos.waiting().size)
        assertEquals(1, app.getSystemService(NotificationManager::class.java).activeNotifications.count { it.id == Notices.BILLS })
        TapReceiver().onReceive(app, Intent(TapReceiver.IGNORE))
        assertTrue(app.photos.waiting().isEmpty())
        assertEquals(0, app.getSystemService(NotificationManager::class.java).activeNotifications.count { it.id == Notices.BILLS })
    }

    @Test fun openingFolioLooksForBillsAndSaysWhenItCannot() = runBlocking {
        allow(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.POST_NOTIFICATIONS)
        val notices = app.getSystemService(NotificationManager::class.java)
        fun shown(id: Int) = notices.activeNotifications.count { it.id == id }
        suspend fun look() = TestListenableWorkerBuilder<LookWorker>(app).build().doWork()
        look()
        assertTrue(WorkManager.getInstance(app).getWorkInfosForUniqueWork("photos-a").get().isEmpty())   // no album picked
        app.photos.pick("k", "K PLUS", true)
        add(5, at = System.currentTimeMillis() + 1000)
        look()
        assertEquals(WorkInfo.State.ENQUEUED, WorkManager.getInstance(app).getWorkInfosForUniqueWork("photos-a").get().single().state)
        assertEquals(1, shown(Notices.BILLS))
        notices.cancelAll()   // as a restart of the phone does
        look()
        assertEquals(1, shown(Notices.BILLS))
        shadowOf(app as Application).denyPermissions(Manifest.permission.READ_MEDIA_IMAGES)
        look()
        assertEquals(1, shown(Notices.BLIND))
        // Nor are the waiting ones given up for deleted.
        val review = Robolectric.buildActivity(ReviewActivity::class.java, ReviewActivity.intent(app)).setup().get()
        assertEquals(SettingsActivity::class.java.name, shadowOf(review).nextStartedActivity.component!!.className)
        assertEquals(listOf(5L), app.photos.waiting())
        allow(Manifest.permission.READ_MEDIA_IMAGES)
        look()
        assertEquals(0, shown(Notices.BLIND))
    }

    @Test fun dcaIsReadAndRemindedAfterTheChosenTime() = runBlocking {
        val zone = ZoneId.of("Asia/Bangkok")
        val p = Portfolio(app, zone)
        val day = LocalDate.of(2026, 12, 31)
        fun at(h: Int) = day.atTime(h, 0).atZone(zone).toInstant().toEpochMilli()
        p.readCloud(object : FakeCloud() {
            override suspend fun dca() = listOf("1" to mapOf<String, Any?>("ticker" to "VOO", "amount" to 5000L, "nextISO" to "2026-12-31"), "2" to mapOf<String, Any?>("ticker" to "OLD"))
            override suspend fun sheet() = "https://evil.example/exec" to "k1"
        })
        assertEquals(listOf("VOO"), p.plans.map { it.ticker })
        assertTrue(p.due(at(8)).isEmpty())
        assertEquals(listOf("VOO"), p.due(at(9)).map { it.ticker })
        assertTrue(p.due(at(10)).isEmpty())
        // Only Apps Script may be read.
        var asked = ""
        Portfolio(app, zone) { asked = it; "{}" }.readTotals()
        assertEquals(Portfolio.SHEET + "?token=k1", asked)
        p.forget()
        Portfolio(app, zone) { asked = it; "{}" }.readTotals()
        assertEquals(Portfolio.SHEET, asked)
    }

    @Test fun cardsAndSubscriptionsAreRemindedOfOnceEach() = runBlocking {
        val zone = ZoneId.systemDefault()
        val p = Portfolio(app, zone)
        val today = p.today()
        fun at(h: Int) = today.atTime(h, 0).atZone(zone).toInstant().toEpochMilli()
        p.remind = false
        p.readCloud(object : FakeCloud() {
            override suspend fun cards() = mapOf("cards" to listOf(mapOf("card" to "KTC", "end" to "x", "due" to today.plusDays(3).toString(), "left" to 1234.5), mapOf("card" to "UOB", "due" to today.plusDays(9).toString(), "left" to 5L)))
            override suspend fun subscriptions() = listOf(mapOf<String, Any?>("name" to "Netflix", "amount" to 419L, "active" to true, "cycle" to "monthly", "startDate" to today.plusDays(1).toString(), "card" to "KTC"))
        })
        assertEquals(listOf("Netflix", "KTC", "UOB"), p.bills.map { it.name })
        assertTrue(p.dueBills(at(8)).isEmpty())
        val due = p.dueBills(at(9))
        assertEquals(listOf("Netflix", "KTC"), due.map { it.name })
        assertTrue(p.dueBills(at(10)).isEmpty())
        allow(Manifest.permission.POST_NOTIFICATIONS)
        due.forEach { Notices(app).due(it, today) }
        val shown = app.getSystemService(NotificationManager::class.java).activeNotifications.filter { it.id == Notices.DUE }.map { it.notification }
        assertEquals(setOf("Netflix จะตัดเงินพรุ่งนี้", "บัตร KTC ครบกำหนดอีก 3 วัน"), shown.map { it.extras.getString("android.title") }.toSet())
        shown.forEach { assertFalse(it.publicVersion.extras.toString().contains("฿")) }
        assertEquals(setOf("cards", "recur"), shown.map { shadowOf(it.contentIntent).savedIntent.data!!.fragment!!.removePrefix("go=") }.toSet())
        p.remindBills = false
        assertTrue(p.dueBills(at(11)).isEmpty())
        assertTrue(p.readAt > 0)
        p.forget()
        assertEquals(0L, p.readAt)
        assertTrue(p.bills.isEmpty())
    }

    @Test fun theScanShortcutOpensThePhotoPicker() {
        val net = app.getSystemService(ConnectivityManager::class.java)
        shadowOf(net).setNetworkCapabilities(net.activeNetwork, ShadowNetworkCapabilities.newInstance().also { shadowOf(it).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) })
        val scan = Robolectric.buildActivity(ScanActivity::class.java).setup().get()
        val asked = shadowOf(scan).nextStartedActivityForResult
        assertTrue(asked.intent.action!!, "PICK_IMAGES" in asked.intent.action!!)
        val shortcuts = File("src/main/res/xml/shortcuts.xml").readText()
        Regex("""targetClass="([^"]+)""").findAll(shortcuts).forEach { app.packageManager.getActivityInfo(ComponentName(app, it.groupValues[1]), 0) }
    }

    @Test fun aFailedReadKeepsTheLastTotals() = runBlocking {
        assertTrue(Portfolio(app) { """{"holdings":[{"Market Value":100,"Unrealized P/L":10}]}""" }.readTotals(5))
        assertFalse(Portfolio(app) { "<html>" }.readTotals(6))
        assertFalse(Portfolio(app) { """{"ok":false,"error":"unauthorized"}""" }.readTotals(7))
        assertEquals(Totals(100.0, 10.0, 5), app.portfolio.totals)
        app.portfolio.forget()
        assertNull(app.portfolio.totals)
    }

    @Test fun theDefaultSheetIsThatOfTheWebApp() = assertTrue(File("../../js/portfolio.js").readText().contains("PORTFOLIO_SHEET_DEFAULT = '${Portfolio.SHEET}'"))

    @Test fun widget() = runBlocking {
        val p = Portfolio(app) { """{"holdings":[{"Market Value":1284500,"Unrealized P/L":-18420}]}""" }
        fun view(name: String): View {
            val v = PortfolioWidget.draw(app).apply(app, FrameLayout(app))
            shot(v, 720, 300, name)
            return v
        }
        assertEquals("฿—", view("widget-empty").findViewById<TextView>(R.id.total).text)
        p.readTotals()
        p.readCloud(object : FakeCloud() {
            override suspend fun dca() = listOf("1" to mapOf<String, Any?>("ticker" to "K-US500X-A(A)", "amount" to 5000L, "nextISO" to app.portfolio.today().plusDays(1).toString()))
            override suspend fun sheet() = null to null
        })
        val v = view("widget")
        assertEquals("฿1,284,500", v.findViewById<TextView>(R.id.total).text)
        assertEquals("-฿18,420 (-1.4%)", v.findViewById<TextView>(R.id.gain).text)
        TapReceiver().onReceive(app, Intent(TapReceiver.HIDE))
        val hidden = view("widget-hidden")
        assertFalse(listOf(R.id.total, R.id.gain, R.id.dca).any { id -> hidden.findViewById<TextView>(id).text.any { it == ',' } })
        RuntimeEnvironment.setQualifiers("+night")
        TapReceiver().onReceive(app, Intent(TapReceiver.HIDE))
        view("widget-night")
        Unit
    }

    @Test fun theSettingsScreenOpensAndIsShownOnce() {
        allow(Manifest.permission.READ_MEDIA_IMAGES)
        add(1); add(2, "camera")
        assertFalse(FolioActivity.setupSeen(app))
        ActivityScenario.launch(SettingsActivity::class.java).use { s ->
            repeat(5) { Thread.sleep(100); shadowOf(android.os.Looper.getMainLooper()).idle() }
            s.onActivity { shot(it.window.decorView, 822, 1800, "settings", laidOut = true) }
        }
        assertTrue(FolioActivity.setupSeen(app))
    }

    @Test fun theSignedInSettings() {
        val screen = Screen(Access.NONE, emptyList(), emptySet(), 0, false, true, true, "me@example.com", true, true, 540, "VOO ฿5,000 · พรุ่งนี้", "KTC ฿1,234 · อีก 3 วัน", "อ่านจาก Folio ล่าสุด 1 ม.ค. 09:30", "0.5", null)
        ActivityScenario.launch(SettingsActivity::class.java).use { s ->
            s.onActivity { it.setContent { Look { SettingsScreen(screen, object : Actions {}) } } }
            repeat(5) { Thread.sleep(100); shadowOf(android.os.Looper.getMainLooper()).idle() }
            s.onActivity { shot(it.window.decorView, 822, 1800, "settings-signed-in", laidOut = true) }
        }
    }

    // The browser helper enables or disables this one on every launch, and Android throws when it is not in the manifest.
    @Test fun whatTheBrowserHelperTouchesIsDeclared() {
        app.packageManager.getActivityInfo(ComponentName(app, ManageDataLauncherActivity::class.java), PackageManager.MATCH_DISABLED_COMPONENTS)
    }

    @Test fun releases() {
        fun release(tag: String) = """{"tag_name":"$tag","name":"0.2","assets":[{"name":"folio.apk","browser_download_url":"https://x/folio.apk"}]}"""
        assertEquals(Release(2, "0.2", "https://x/folio.apk"), Updates.parse(release("app-v2")))
        assertNull(Updates.parse(release("v2")))
    }

    private fun shot(v: View, w: Int, h: Int, name: String, laidOut: Boolean = false) {
        if (!laidOut) {
            v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
            v.layout(0, 0, w, h)
        }
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        v.draw(Canvas(b))
        File("build/screens").apply { mkdirs() }.resolve("$name-${android.os.Build.VERSION.SDK_INT}.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}

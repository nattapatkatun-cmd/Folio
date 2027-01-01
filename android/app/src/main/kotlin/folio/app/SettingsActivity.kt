package folio.app

import android.Manifest
import android.app.TimePickerDialog
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.plus
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

data class Screen(
    val access: Access, val albums: List<AlbumRow>, val picked: Set<String>, val waiting: Int, val canRepeat: Boolean,
    val notices: Boolean, val configured: Boolean, val email: String?, val remind: Boolean, val remindBills: Boolean, val minute: Int, val next: String?, val nextBill: String?, val read: String?,
    val version: String, val update: Release?, val busy: Boolean = false, val error: String? = null,
)

interface Actions {
    fun openFolio() {}
    fun allowPhotos() {}
    fun appInfo() {}
    fun pick(album: AlbumRow, on: Boolean) {}
    fun review(again: Boolean) {}
    fun allowNotices() {}
    fun signIn() {}
    fun signOut() {}
    fun remind(on: Boolean) {}
    fun remindBills(on: Boolean) {}
    fun chooseTime() {}
    fun update() {}
}

/** Shown once before Folio, and after that from a long press on the icon. */
class SettingsActivity : ComponentActivity(), Actions {
    private val app get() = application as FolioApp
    private var screen by mutableStateOf<Screen?>(null)
    private var busy = false
    private var error: String? = null
    private val ask = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { reload() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        hideFromRecents()
        enableEdgeToEdge()
        FolioActivity.markSetupSeen(this)
        Work.start(this)
        setContent { Look { screen?.let { SettingsScreen(it, this) } } }
        lifecycleScope.launch { app.updateError.collect { if (it != null) { error = it; app.updateError.value = null; reload() } } }
        lifecycleScope.launch { app.cloudError.collect { if (it != null) { error = it; reload() } } }
        lifecycleScope.launch { app.updates.look(every = 10 * 60 * 1000L); reload() }
    }

    override fun onResume() {
        super.onResume()
        reload()
        read()
    }

    /** What Folio says now, on every return to this screen: the last copy may be older than the app itself. */
    private fun read() {
        if (app.account == null || reading?.isActive == true) return
        reading = lifecycleScope.launch {
            if (error == app.cloudError.value) error = null   // not an error of something else
            app.refresh()
            app.cloudError.value?.let { error = it }
        }.also { it.invokeOnCompletion { reload() } }
        reload()
    }
    private var reading: Job? = null

    private fun reload() {
        lifecycleScope.launch {
            val access = app.photos.access()
            val albums = if (access == Access.ALL) withContext(Dispatchers.IO) { app.photos.albums() } else emptyList()
            val today = app.portfolio.today()
            screen = Screen(
                access, albums, app.photos.picked().mapTo(HashSet()) { it.id }, app.photos.waiting().size, app.photos.lastSent().isNotEmpty(),
                Notices(app).allowed(), app.configured, app.account?.email, app.portfolio.remind, app.portfolio.remindBills, app.portfolio.minute,
                app.portfolio.plans.firstOrNull()?.let { "${it.ticker} ${baht(it.amount)} · ${whenDue(it, today)}" },
                app.portfolio.bills.firstOrNull()?.let { "${it.name} ${baht(it.amount)} · ${whenLeft(it, today)}" },
                when {
                    reading?.isActive == true -> "กำลังอ่านข้อมูลจาก Folio…"
                    app.portfolio.readAt == 0L -> null
                    else -> "อ่านจาก Folio ล่าสุด " + SimpleDateFormat("d MMM HH:mm", Locale.forLanguageTag("th")).format(Date(app.portfolio.readAt))
                },
                app.updates.version, app.updates.known(), busy, error,
            )
        }
    }

    private fun doing(block: suspend () -> Unit) {
        if (busy) return
        busy = true; error = null; reload()
        lifecycleScope.launch {
            try { block() } catch (e: CancellationException) { throw e }
            catch (e: androidx.credentials.exceptions.GetCredentialCancellationException) { /* the user's choice */ }
            catch (e: Exception) { error = e.message ?: e.javaClass.simpleName }
            finally { busy = false; reload() }
        }
    }

    override fun openFolio() = startActivity(Intent(this, FolioActivity::class.java).setAction(Intent.ACTION_MAIN))
    override fun allowPhotos() = ask.launch(arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED))
    override fun appInfo() = startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
    override fun review(again: Boolean) = startActivity(ReviewActivity.intent(this, again))

    override fun pick(album: AlbumRow, on: Boolean) {
        app.photos.pick(album.id, album.name, on)
        if (app.photos.picked().isEmpty()) Work.stopPhotos(this) else Work.watchPhotos(this)
        reload()
    }

    override fun allowNotices() {
        // Refused twice, Android no longer asks: then only its settings help.
        if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) || !asked) ask.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
        else startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
        asked = true
    }
    private var asked = false

    override fun signIn() = doing {
        FirebaseAuth.getInstance().signInWithCredential(GoogleAuthProvider.getCredential(googleIdToken(this), null)).await()
        app.portfolio.forget()
        app.refresh()
        app.cloudError.value?.let { error(it) }
    }

    override fun signOut() {
        FirebaseAuth.getInstance().signOut()
        app.portfolio.forget()
        PortfolioWidget.redraw(this)
        reload()
    }

    override fun remind(on: Boolean) { app.portfolio.remind = on; reload() }
    override fun remindBills(on: Boolean) { app.portfolio.remindBills = on; reload() }
    override fun chooseTime() {
        val m = app.portfolio.minute
        TimePickerDialog(this, { _, hour, minute -> app.portfolio.minute = hour * 60 + minute; reload() }, m / 60, m % 60, true).show()
    }

    override fun update() = doing { app.updates.known()?.let { app.updates.install(it) } }
}

@Composable
fun Look(content: @Composable () -> Unit) {
    val colors = if (isSystemInDarkTheme()) darkColorScheme(
        primary = Color(0xFFFFA9BD), onPrimary = Color(0xFF5A1129), background = Color(0xFF1C1416), surface = Color(0xFF1C1416),
        surfaceContainerHighest = Color(0xFF2E2125), error = Color(0xFFFF8A80),
    ) else lightColorScheme(
        primary = Color(0xFFB93455), onPrimary = Color.White, background = Color(0xFFFFF7F9), surface = Color(0xFFFFF7F9),
        surfaceContainerHighest = Color(0xFFFCE8EE), error = Color(0xFFB3261E),
    )
    MaterialTheme(colors) { Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, content = content) }
}

@Composable
fun SettingsScreen(s: Screen, on: Actions) {
    var all by remember { mutableStateOf(false) }
    val first = s.albums.filter { it.id in s.picked || looksLikeSlips(it.name) }.ifEmpty { s.albums.take(5) }
    val shown = if (all) s.albums else first
    LazyColumn(
        contentPadding = WindowInsets.safeDrawing.asPaddingValues() + PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxSize(),
    ) {
        item {
            Column(Modifier.widthIn(max = 600.dp).fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                Text("ตั้งค่าแอป Folio", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                s.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Button({ on.openFolio() }, Modifier.fillMaxWidth()) { Text("เปิด Folio") }
                Soft("ครั้งแรกให้เปิด Folio และเข้าสู่ระบบหนึ่งครั้งก่อนส่งบิล กลับมาหน้านี้ได้โดยกดค้างที่ไอคอนแอป")
            }
        }
        if (s.update != null) item {
            Part("มีเวอร์ชันใหม่ ${s.update.name}") {
                Soft("เวอร์ชันที่ใช้อยู่ ${s.version}")
                Button({ on.update() }, enabled = !s.busy) { Text(if (s.busy) "กำลังดาวน์โหลด…" else "อัปเดต") }
            }
        }
        if (!s.notices) item {
            Part("การแจ้งเตือนปิดอยู่") {
                Soft("ต้องเปิดก่อน แอปจึงจะบอกได้ว่าเจอบิลหรือใกล้ถึงกำหนดจ่าย")
                Button({ on.allowNotices() }) { Text("เปิดการแจ้งเตือน") }
            }
        }
        item {
            Part("เจอบิลจากรูปใหม่") {
                when (s.access) {
                    Access.NONE -> {
                        Soft("แอปดูเฉพาะรูปใหม่ในอัลบั้มที่คุณเลือก และส่งให้ Gemini อ่านเมื่อคุณแตะเท่านั้น")
                        Button({ on.allowPhotos() }) { Text("อนุญาตให้เข้าถึงรูป") }
                    }
                    Access.SOME -> {
                        Soft("ตอนนี้อนุญาตเฉพาะบางรูป แอปจึงไม่เห็นรูปใหม่ ให้เลือก \"อนุญาตทั้งหมด\" ใน สิทธิ์ > รูปภาพและวิดีโอ")
                        Button({ on.appInfo() }) { Text("เปิดหน้าสิทธิ์ของแอป") }
                    }
                    Access.ALL -> {
                        if (s.waiting > 0) Button({ on.review(false) }) { Text("ตรวจบิลที่รออยู่ ${s.waiting} รูป") }
                        Soft(if (s.picked.isEmpty()) "เลือกอัลบั้มที่แอปธนาคารเก็บสลิปไว้" else "เฝ้าอยู่ ${s.picked.size} อัลบั้ม นับเฉพาะรูปที่เข้ามาหลังจากเลือก")
                        shown.forEach { a ->
                            val picked = a.id in s.picked
                            Row(Modifier.fillMaxWidth().clickable { on.pick(a, !picked) }, verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(picked, { on.pick(a, it) })
                                Text(a.name, Modifier.weight(1f))
                                Soft("${a.count} รูป")
                            }
                        }
                        if (all || first.size < s.albums.size) TextButton({ all = !all }) { Text(if (all) "ย่อรายการ" else "ดูอัลบั้มทั้งหมด ${s.albums.size}") }
                        if (s.canRepeat) TextButton({ on.review(true) }) { Text("ส่งรูปชุดล่าสุดอีกครั้ง") }
                    }
                }
            }
        }
        item {
            Part("เตือนก่อนถึงกำหนด และพอร์ต") {
                if (!s.configured) Soft("แอปนี้ถูกสร้างโดยไม่มีไฟล์ตั้งค่า Firebase จึงเตือนและอ่านพอร์ตที่ล็อกไว้ไม่ได้")
                else if (s.email == null) {
                    Soft("เข้าสู่ระบบด้วยบัญชีเดียวกับใน Folio เพื่อเตือนบัตร Subscription และ DCA และแสดงพอร์ตในวิดเจ็ต")
                    Button({ on.signIn() }, enabled = !s.busy) { Text(if (s.busy) "กำลังเข้าสู่ระบบ…" else "เข้าสู่ระบบด้วย Google") }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("เตือนเมื่อถึงกำหนด DCA", Modifier.weight(1f))
                        Switch(s.remind, { on.remind(it) })
                    }
                    Soft(s.next?.let { "ครั้งถัดไป: $it" } ?: "ยังไม่มีแผน DCA ที่ระบุวันที่")
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("เตือนบัตรครบกำหนด (3 วันและ 1 วันก่อน) และ Subscription (1 วันก่อน)", Modifier.weight(1f))
                        Switch(s.remindBills, { on.remindBills(it) })
                    }
                    Soft(s.nextBill?.let { "ถัดไป: $it" } ?: if (s.read == null) "ยังไม่ได้อ่านข้อมูลจาก Folio"
                        else "ไม่พบยอดที่รอจ่าย บัตรจะขึ้นเมื่อมีรายการรูดในรอบบิลนั้น และยังไม่ได้กดว่าจ่ายแล้ว")
                    s.read?.let { Soft(it) }
                    if (s.remind || s.remindBills) OutlinedButton({ on.chooseTime() }) { Text("เวลาเตือน %02d:%02d".format(s.minute / 60, s.minute % 60)) }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Soft(s.email, Modifier.weight(1f))
                        TextButton({ on.signOut() }) { Text("ออกจากระบบ") }
                    }
                }
                Soft("วิดเจ็ต: กดค้างที่หน้าจอหลัก > Widgets > Folio")
            }
        }
        item { Soft("เวอร์ชัน ${s.version}") }
    }
}

@Composable
private fun Part(title: String, content: @Composable ColumnScope.() -> Unit) = Card(Modifier.widthIn(max = 600.dp).fillMaxWidth()) {
    Column(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        content()
    }
}

@Composable
private fun Soft(text: String, modifier: Modifier = Modifier) = Text(text, modifier, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

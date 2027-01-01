package folio.app

import android.app.AlarmManager
import android.content.Context
import androidx.core.content.edit
import androidx.core.net.toUri
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** The user's Folio documents, always from the server: an old copy would remind of what is already bought. */
interface Cloud {
    suspend fun dca(): List<Pair<String, Map<String, Any?>>>
    suspend fun subscriptions(): List<Map<String, Any?>>
    /** What is still to pay on the cards (settings/due). */
    suspend fun cards(): Map<String, Any?>
    /** Address and secret key of the Portfolio Sheet. */
    suspend fun sheet(): Pair<String?, String?>
}

object FirestoreCloud : Cloud {
    // The web app keeps everything under this name, not under the account's id (UID in index.html).
    private fun path(name: String) = FirebaseFirestore.getInstance().collection("users/nattapat/$name")
    override suspend fun dca() = path("dca").get(Source.SERVER).await().documents.map { it.id to it.data.orEmpty() }
    override suspend fun subscriptions() = path("subscriptions").get(Source.SERVER).await().documents.map { it.data.orEmpty() }
    override suspend fun cards() = path("settings").document("due").get(Source.SERVER).await().data.orEmpty()
    override suspend fun sheet() = path("settings").document("urls").get(Source.SERVER).await().run { getString("PORTFOLIO_SHEET_URL") to getString("SHEET_KEY") }
}

/** What the widget shows and the reminders need. */
class Portfolio(private val context: Context, private val zone: ZoneId = ZoneId.systemDefault(), private val fetch: suspend (String) -> String = ::download) {
    private val prefs = context.getSharedPreferences("portfolio", Context.MODE_PRIVATE)

    var hidden: Boolean
        get() = prefs.getBoolean("hidden", false)
        set(v) = prefs.edit { putBoolean("hidden", v) }
    var remind: Boolean
        get() = prefs.getBoolean("remind", true)
        set(v) { prefs.edit { putBoolean("remind", v) }; arm() }
    var remindBills: Boolean
        get() = prefs.getBoolean("remindBills", true)
        set(v) { prefs.edit { putBoolean("remindBills", v) }; arm() }
    /** Minutes after midnight. */
    var minute: Int
        get() = prefs.getInt("minute", 9 * 60)
        set(v) { prefs.edit { putInt("minute", v) }; arm() }

    val totals get() = Totals.parse(prefs.getString("totals", null))
    val plans: List<DcaPlan> get() = JSONObject(prefs.getString("plans", null) ?: "{}").let { o ->
        o.keys().asSequence().mapNotNull { id -> o.getJSONObject(id).let { p -> dcaPlan(id, mapOf("ticker" to p.optString("ticker"), "amount" to p.opt("amount"), "nextISO" to p.optString("nextISO"))) } }.sortedBy { it.next }.toList()
    }

    /** The next first, without those of the past. */
    val bills: List<Bill> get() = JSONArray(prefs.getString("bills", null) ?: "[]").let { a ->
        List(a.length()) { a.getJSONObject(it).run { Bill(Kind.valueOf(getString("kind")), getString("name"), getDouble("amount"), LocalDate.parse(getString("date")), getString("card")) } }
    }.filter { it.date >= today() }.sortedBy { it.date }

    /** When the reminders were last read from Folio; 0 when never. */
    val readAt get() = prefs.getLong("readAt", 0)

    /** For another account. */
    fun forget() = prefs.edit { remove("bills"); remove("readAt"); remove("saidBills"); remove("plans"); remove("said"); remove("url"); remove("key"); remove("totals") }

    suspend fun readTotals(now: Long = System.currentTimeMillis()): Boolean {
        val url = (prefs.getString("url", null) ?: SHEET).toUri().buildUpon()
        prefs.getString("key", null)?.trim()?.takeIf { it.isNotEmpty() }?.let { url.appendQueryParameter("token", it) }
        val text = fetch(url.build().toString())
        val totals = Totals.ofSheet(text, now) ?: return false
        prefs.edit { putString("totals", totals.toText()) }
        return true
    }

    suspend fun readCloud(cloud: Cloud, today: LocalDate = today()) {
        // Checked, because it decides where this app connects to.
        val (address, key) = cloud.sheet()
        val url = address?.trim()?.takeIf { it.startsWith("https://script.google.com/") }
        val plans = JSONObject()
        cloud.dca().forEach { (id, doc) -> dcaPlan(id, doc)?.let { plans.put(id, JSONObject().put("ticker", it.ticker).put("amount", it.amount).put("nextISO", it.next.toString())) } }
        val bills = JSONArray((cardBills(cloud.cards()) + cloud.subscriptions().mapNotNull { subBill(it, today) }).map {
            JSONObject().put("kind", it.kind.name).put("name", it.name).put("amount", it.amount).put("date", it.date.toString()).put("card", it.card)
        })
        prefs.edit { putString("bills", bills.toString()); putLong("readAt", System.currentTimeMillis()); putString("url", url); putString("key", key); putString("plans", plans.toString()) }
    }

    /** What to remind of now; it counts as said. Call after readCloud. */
    fun due(now: Long = System.currentTimeMillis()): List<DcaPlan> {
        val day = dayToRemind(now)
        if (!remind || day == null) return emptyList()
        return once("said") { dueReminders(plans, it, day) }
    }

    /** The same for the cards and subscriptions. */
    fun dueBills(now: Long = System.currentTimeMillis()): List<Bill> {
        val day = dayToRemind(now)
        if (!remindBills || day == null) return emptyList()
        return once("saidBills") { billReminders(bills, it, day) }
    }

    /** Null before the chosen time. */
    private fun dayToRemind(now: Long) = Instant.ofEpochMilli(now).atZone(zone).takeIf { it.hour * 60 + it.minute >= minute }?.toLocalDate()

    private fun <T> once(key: String, look: (Map<String, Int>) -> Pair<List<T>, Map<String, Int>>): List<T> {
        val (due, said) = look(JSONObject(prefs.getString(key, null) ?: "{}").let { o -> o.keys().asSequence().associateWith { o.getInt(it) } })
        prefs.edit { putString(key, JSONObject(said).toString()) }
        return due
    }

    /** Inexact on purpose: minutes do not matter here, and exact alarms need one more permission. */
    fun arm(now: Long = System.currentTimeMillis()) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val tap = TapReceiver.tap(context, TapReceiver.REMIND)
        if (!remind && !remindBills) return alarms.cancel(tap)
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextAlarm(now, minute, zone), tap)
    }

    fun today(): LocalDate = LocalDate.now(zone)

    companion object {
        /** PORTFOLIO_SHEET_DEFAULT in js/portfolio.js, until settings/urls says otherwise. */
        const val SHEET = "https://script.google.com/macros/s/AKfycbxKHbm-Ge9XTk5CRKstK1UEMhamsXpvWCAJCcEcnYqyLqEoXWgGXzg0ubzEJpZeIxo/exec"

        fun nextAlarm(now: Long, minute: Int, zone: ZoneId): Long {
            val day = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
            return listOf(day, day.plusDays(1)).map { it.atStartOfDay(zone).plusMinutes(minute.toLong()).toInstant().toEpochMilli() }.first { it > now }
        }
    }
}

private suspend fun download(url: String): String = withContext(Dispatchers.IO) {
    (URL(url).openConnection() as HttpURLConnection).run {
        connectTimeout = 15_000
        readTimeout = 30_000   // Apps Script is slow to start
        try {
            check(responseCode == 200) { "HTTP $responseCode" }
            inputStream.bufferedReader().readText()
        } finally { disconnect() }
    }
}

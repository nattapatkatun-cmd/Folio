package folio.app

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToLong
import org.json.JSONArray
import org.json.JSONObject

// Everything here is plain logic, tested in CoreTest.

/** `since`: seconds. Photos that were already there when the album was picked are not new. */
data class Album(val id: String, val name: String, val since: Long)
data class Photo(val id: Long, val album: String, val added: Long)

/** Photos of the picked albums that were not seen before, oldest first. */
fun newPhotos(photos: List<Photo>, albums: List<Album>, seen: Set<String>): List<Photo> {
    val since = albums.associate { it.id to it.since }
    return photos.filter { p -> since[p.album]?.let { p.added >= it } == true && p.id.toString() !in seen }.sortedWith(compareBy({ it.added }, { it.id }))
}

private val SLIPS = listOf(
    "slip", "สลิป", "receipt", "ใบเสร็จ", "bill", "บิล", "k plus", "kplus", "kbank", "make", "scb", "krungthai", "next", "bualuang", "bangkok bank",
    "ttb", "krungsri", "kma", "uob", "gsb", "mymo", "baac", "ghb", "kkp", "cimb", "lhb", "tisco", "dime", "truemoney", "paotang", "เป๋าตัง", "shopeepay", "line pay",
)

/** Only decides the order of the list. The user picks. */
fun looksLikeSlips(name: String) = name.lowercase().let { n -> SLIPS.any { it in n } }

data class DcaPlan(val id: String, val ticker: String, val amount: Double, val next: LocalDate) {
    /** 0 = due today, negative = not yet. */
    fun late(today: LocalDate) = ChronoUnit.DAYS.between(next, today)
}

fun dcaPlan(id: String, doc: Map<String, Any?>): DcaPlan? {
    val next = runCatching { LocalDate.parse(doc["nextISO"] as String) }.getOrNull() ?: return null
    return DcaPlan(id, (doc["ticker"] as? String).orEmpty().ifBlank { "—" }, number(doc["amount"]) ?: 0.0, next)
}

/** On the day, then after 1, 3 and 7 days, and then no more until the plan moves to its next date. */
private val STAGES = listOf(0L, 1L, 3L, 7L)

/** The plans to remind of now, and what was said once that is done. A key holds the date, so a new round starts over. */
fun dueReminders(plans: List<DcaPlan>, said: Map<String, Int>, today: LocalDate): Pair<List<DcaPlan>, Map<String, Int>> {
    fun key(p: DcaPlan) = "${p.id}|${p.next}"
    val stages = plans.associateWith { p -> STAGES.count { it <= p.late(today) } }
    val due = plans.filter { stages.getValue(it) > (said[key(it)] ?: 0) }.sortedBy { it.next }
    return due to plans.filter { stages.getValue(it) > 0 }.associate { key(it) to maxOf(stages.getValue(it), said[key(it)] ?: 0) }
}

/** The same sums as applySheetData in js/advisor.js. */
data class Totals(val value: Double, val gain: Double, val at: Long) {
    val percent: Double? get() = (value - gain).takeIf { it > 0 }?.let { gain / it * 100 }
    fun toText(): String = JSONObject().put("value", value).put("gain", gain).put("at", at).toString()

    companion object {
        fun parse(text: String?): Totals? = runCatching { JSONObject(text!!).run { Totals(getDouble("value"), getDouble("gain"), getLong("at")) } }.getOrNull()

        /** Null when the answer is not a portfolio, so that a good number is never replaced by an error. */
        fun ofSheet(text: String, at: Long): Totals? {
            val rows: JSONArray = runCatching { JSONObject(text) }.getOrNull()?.takeIf { !it.has("error") || it.isNull("error") }?.optJSONArray("holdings") ?: return null
            var value = 0.0
            var gain = 0.0
            for (i in 0 until rows.length()) rows.optJSONObject(i)?.let { row ->
                value += number(row.opt("Market Value")) ?: 0.0
                gain += number(row.opt("Unrealized P/L")) ?: 0.0
            }
            return if (value > 0) Totals(value, gain, at) else null
        }
    }
}

fun number(v: Any?): Double? = ((v as? Number)?.toDouble() ?: (v as? String)?.trim()?.toDoubleOrNull())?.takeIf { it.isFinite() }

fun baht(v: Double) = (if (v.roundToLong() < 0) "-" else "") + "฿" + String.format(Locale.US, "%,d", abs(v.roundToLong()))
fun signedBaht(v: Double) = (if (v.roundToLong() > 0) "+" else "") + baht(v)

private val MONTHS = listOf("ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.")
fun shortDate(d: LocalDate) = "${d.dayOfMonth} ${MONTHS[d.monthValue - 1]}"
fun whenDue(p: DcaPlan, today: LocalDate) = when (val late = p.late(today)) {
    0L -> "วันนี้"
    -1L -> "พรุ่งนี้"
    else -> if (late > 0) "เลยมา $late วัน" else shortDate(p.next)
}

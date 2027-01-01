package folio.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import java.time.LocalDate

class Notices(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    fun allowed() = manager.areNotificationsEnabled()

    /** `quiet`: only correct the number that is already there. */
    fun bills(waiting: Int, quiet: Boolean = false) {
        if (waiting == 0) return manager.cancel(BILLS)
        val first = minOf(waiting, Photos.BATCH)
        post(BILLS, "bills" to "เจอบิลใหม่", "เจอรูปใหม่ในอัลบั้มบิล $waiting รูป", if (first < waiting) "แตะเพื่อตรวจ $first รูปแรก" else "แตะเพื่อให้ Folio อ่าน แล้วตรวจก่อนบันทึก", ReviewActivity.intent(context)) {
            setOnlyAlertOnce(quiet)
            setSilent(quiet)
            addAction(0, "ไม่ใช่บิล", TapReceiver.tap(context, TapReceiver.IGNORE))
        }
    }

    /** Without access to all photos nothing new is ever found, and nothing else would say so. */
    fun blind(on: Boolean) {
        if (!on) return manager.cancel(BLIND)
        post(BLIND, "bills" to "เจอบิลใหม่", "Folio มองไม่เห็นรูปใหม่", "แตะเพื่ออนุญาตให้เข้าถึงรูปทั้งหมด แล้วแอปจะเจอบิลเองอีกครั้ง", Intent(context, SettingsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) { setOnlyAlertOnce(true) }
    }

    /** One for each, so that a new one does not push out one not dealt with yet. */
    fun due(b: Bill, today: LocalDate) {
        val card = b.kind == Kind.CARD
        val title = if (card) "บัตร ${b.name} ครบกำหนด${whenLeft(b, today)}" else "${b.name} จะตัดเงิน${whenLeft(b, today)}"
        val text = listOf(baht(b.amount), shortDate(b.date), b.card).filter { it.isNotBlank() }.joinToString(" · ")
        post(DUE, "due" to "เตือนบัตรและ Subscription", title, text, if (card) FolioActivity.at(context, "cards") else FolioActivity.at(context, "recur"), "${b.kind}|${b.name}") {
            private("due", if (card) "บัตรใกล้ครบกำหนด" else "Subscription ใกล้ตัดเงิน")
        }
    }

    /** Amounts stay off a locked screen. */
    private fun NotificationCompat.Builder.private(channel: String, title: String) {
        setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        setPublicVersion(NotificationCompat.Builder(context, channel).setSmallIcon(R.drawable.ic_notification).setContentTitle(title).build())
    }

    fun dca(due: List<DcaPlan>, today: LocalDate) {
        if (due.isEmpty()) return
        val title = due.singleOrNull()?.let { "ถึงกำหนด DCA ${it.ticker}" } ?: "ถึงกำหนด DCA ${due.size} แผน"
        val lines = due.joinToString("\n") { "${if (due.size > 1) it.ticker + " " else ""}${baht(it.amount)} · ${whenDue(it, today)}" }
        post(DCA, "dca" to "เตือน DCA", title, lines, FolioActivity.at(context, "dca")) {
            private("dca", "ถึงกำหนด DCA")
        }
    }

    fun update(name: String) = post(UPDATE, "updates" to "เวอร์ชันใหม่", "Folio มีเวอร์ชันใหม่ $name", "แตะเพื่ออัปเดต", Intent(context, SettingsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    private fun post(id: Int, channel: Pair<String, String>, title: String, text: String, open: Intent, tag: String? = null, more: NotificationCompat.Builder.() -> Unit = {}) {
        manager.createNotificationChannel(NotificationChannel(channel.first, channel.second, NotificationManager.IMPORTANCE_DEFAULT))
        manager.notify(tag, id, NotificationCompat.Builder(context, channel.first)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFFD95070.toInt())
            .setContentTitle(title).setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .apply(more)
            .build())
    }

    companion object {
        const val BILLS = 1
        const val DCA = 2
        const val UPDATE = 3
        const val DUE = 4
        const val BLIND = 5
    }
}

/** Buttons that do not open the app, and the alarm of the reminders. */
class TapReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as FolioApp
        when (intent.action) {
            IGNORE -> { app.photos.handled(app.photos.waiting(), sent = false); Notices(app).bills(0) }
            HIDE -> { app.portfolio.hidden = !app.portfolio.hidden; PortfolioWidget.redraw(app) }
            REFRESH, REMIND -> Work.now(app)
        }
    }

    companion object {
        const val IGNORE = "folio.IGNORE"
        const val HIDE = "folio.HIDE"
        const val REFRESH = "folio.REFRESH"
        const val REMIND = "folio.REMIND"
        fun tap(context: Context, action: String): PendingIntent =
            PendingIntent.getBroadcast(context, 0, Intent(context, TapReceiver::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
}

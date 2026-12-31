package folio.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.text.format.DateFormat
import android.widget.RemoteViews
import java.time.Instant
import java.time.ZoneId
import java.util.Date
import java.util.Locale

class PortfolioWidget : AppWidgetProvider() {
    override fun onEnabled(context: Context) = Work.now(context)
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = manager.updateAppWidget(ids, draw(context))

    companion object {
        private fun ids(context: Context) = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, PortfolioWidget::class.java))
        fun placed(context: Context) = ids(context).isNotEmpty()
        fun redraw(context: Context) { if (placed(context)) AppWidgetManager.getInstance(context).updateAppWidget(ids(context), draw(context)) }

        fun draw(context: Context): RemoteViews {
            val p = (context.applicationContext as FolioApp).portfolio
            val totals = p.totals
            val today = p.today()
            val next = p.plans.firstOrNull()
            return RemoteViews(context.packageName, R.layout.widget).apply {
                setTextViewText(R.id.time, "พอร์ต" + (totals?.let { " · " + clock(context, it.at) } ?: " · ยังไม่มีข้อมูล"))
                setTextViewText(R.id.total, when { totals == null -> "฿—"; p.hidden -> "฿••••••"; else -> baht(totals.value) })
                val percent = totals?.percent?.let { String.format(Locale.US, "%+.1f%%", it) }.orEmpty()
                setTextViewText(R.id.gain, when { totals == null -> "แตะปุ่มอัปเดตเพื่อดึงข้อมูล"; p.hidden -> percent; else -> "${signedBaht(totals.gain)} ($percent)" })
                setColor(R.id.gain, "setTextColor", when { totals == null -> R.color.widget_soft; totals.gain < 0 -> R.color.widget_loss; else -> R.color.widget_gain })
                setTextViewText(R.id.dca, next?.let { "DCA ${it.ticker}" + (if (p.hidden) "" else " " + baht(it.amount)) + " · " + whenDue(it, today) }.orEmpty())
                setOnClickPendingIntent(R.id.hide, TapReceiver.tap(context, TapReceiver.HIDE))
                setOnClickPendingIntent(R.id.refresh, TapReceiver.tap(context, TapReceiver.REFRESH))
                setOnClickPendingIntent(android.R.id.background, open(context, 10, "overview"))
                setOnClickPendingIntent(R.id.dca, open(context, 11, "dca"))
                setOnClickPendingIntent(R.id.bill, open(context, 12, "bill-add"))
            }
        }

        private fun open(context: Context, code: Int, page: String) =
            PendingIntent.getActivity(context, code, FolioActivity.at(context, page), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /** The time, or the day when it was not today: an old number must not pass for a new one. */
        private fun clock(context: Context, at: Long): String {
            val zone = ZoneId.systemDefault()
            val day = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
            return if (day == Instant.now().atZone(zone).toLocalDate()) DateFormat.getTimeFormat(context).format(Date(at)) else shortDate(day)
        }
    }
}

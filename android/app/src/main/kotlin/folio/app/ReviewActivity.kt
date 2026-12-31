package folio.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Shows nothing: hands the waiting photos to Folio, which reads them and asks before it saves. */
class ReviewActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        hideFromRecents()
        if (savedInstanceState != null) return finish()
        val photos = (application as FolioApp).photos
        val again = intent.getBooleanExtra(AGAIN, false)
        val ids = if (again) photos.lastSent() else photos.waiting().take(Photos.BATCH)
        // Without a connection the reading would fail and the photos would no longer be waiting.
        if (ids.isNotEmpty() && !online(this)) return stop("ไม่มีอินเทอร์เน็ต บิลยังรอตรวจอยู่")
        lifecycleScope.launch {
            val copies = withContext(Dispatchers.IO) { photos.copies(ids) }
            if (copies.isEmpty()) {
                photos.handled(ids, sent = false)
                Toast.makeText(this@ReviewActivity, "ไม่มีรูปที่รอตรวจ", Toast.LENGTH_SHORT).show()
            }
            startActivity(if (copies.isEmpty()) FolioActivity.at(this@ReviewActivity, "bills") else FolioActivity.share(this@ReviewActivity, copies))
            if (copies.isNotEmpty()) photos.handled(ids, sent = true)
            Notices(this@ReviewActivity).bills(photos.waiting().size, quiet = true)
            finish()
        }
    }

    private fun stop(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show()
        finish()
    }

    companion object {
        private const val AGAIN = "again"
        fun intent(context: Context, again: Boolean = false): Intent =
            Intent(context, ReviewActivity::class.java).putExtra(AGAIN, again).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}

/** No picture of this screen in Recents, and no screenshots of it. Folio itself is drawn by the browser: js/privacy.js. */
fun Activity.hideFromRecents() = window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)

fun online(context: Context): Boolean = context.getSystemService(ConnectivityManager::class.java).run {
    getNetworkCapabilities(activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
}

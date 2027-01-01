package folio.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsClient
import androidx.core.content.edit
import androidx.core.net.toUri
import com.google.androidbrowserhelper.trusted.LauncherActivity
import com.google.androidbrowserhelper.trusted.TwaLauncher
import java.util.UUID

/**
 * The launcher icon: Folio itself, full screen in the browser, with the same storage and sign-in as
 * the website. Needs this app's signing key in the site's /.well-known/assetlinks.json: without it
 * there is an address bar, and Chrome does not pass shared photos on (android/README.md).
 */
class FolioActivity : LauncherActivity() {
    // Only from the icon: a shared slip must not end up on the settings screen.
    private val setup by lazy { !setupSeen(this) && intent.action == Intent.ACTION_MAIN }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (setup && !isFinishing) {
            startActivity(Intent(this, SettingsActivity::class.java))
            finish()
        }
    }

    override fun shouldLaunchImmediately() = !setup

    override fun launchTwa() {
        Work.start(this)
        Work.soon(this, minutes = 5)   // the widget and the reminder, after what is about to be changed
        Work.look(this)
        super.launchTwa()
    }

    // Shared photos are known to work with Chrome; other browsers may open Folio and drop them.
    override fun createTwaLauncher(): TwaLauncher =
        if (CustomTabsClient.getPackageName(this, listOf(CHROME), true) == CHROME) TwaLauncher(this, CHROME) else super.createTwaLauncher()

    // The browser helper drops the photos of our own provider unless told otherwise.
    override fun isTrustedContentUri(uri: Uri?) = uri?.authority == "$packageName.files" || super.isTrustedContentUri(uri)

    companion object {
        private const val CHROME = "com.android.chrome"

        /** Folio at one of its pages (FOLIO_LINKS in js/bill.js). */
        fun at(context: Context, page: String): Intent = open(context).setData("https://nattapatkatun-cmd.github.io/Folio/#go=$page".toUri())

        /** Folio with photos to read, as if they had been shared to it. */
        fun share(context: Context, photos: List<Uri>): Intent = open(context)
            .setAction(Intent.ACTION_SEND_MULTIPLE)
            .setType("image/*")
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(photos))

        private fun open(context: Context) = Intent(context, FolioActivity::class.java)
            // Never equal to an earlier one: Android would only bring the open Folio to the front.
            .setIdentifier(UUID.randomUUID().toString())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        private fun prefs(context: Context) = context.getSharedPreferences("app", MODE_PRIVATE)
        fun setupSeen(context: Context) = prefs(context).getBoolean("setup", false)
        fun markSetupSeen(context: Context) = prefs(context).edit { putBoolean("setup", true) }
    }
}

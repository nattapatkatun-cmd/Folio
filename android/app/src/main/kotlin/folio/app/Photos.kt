package folio.app

import android.Manifest.permission.READ_MEDIA_IMAGES
import android.Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.net.Uri
import android.provider.MediaStore.Images.Media
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.content.edit
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

enum class Access { ALL, SOME, NONE }
data class AlbumRow(val id: String, val name: String, val count: Int)

/**
 * Finds new photos in the albums the user picked and keeps them until they are reviewed. Nothing
 * leaves the phone here: Folio reads a photo with Gemini only after the user has tapped to review it.
 */
class Photos(private val context: Context, private val now: () -> Long = System::currentTimeMillis) {
    private val prefs = context.getSharedPreferences("photos", Context.MODE_PRIVATE)

    fun access() = when (PERMISSION_GRANTED) {
        context.checkSelfPermission(READ_MEDIA_IMAGES) -> Access.ALL
        context.checkSelfPermission(READ_MEDIA_VISUAL_USER_SELECTED) -> Access.SOME
        else -> Access.NONE
    }

    fun picked(): List<Album> = JSONArray(prefs.getString("albums", null) ?: "[]").let { a ->
        List(a.length()) { a.getJSONObject(it).run { Album(getString("id"), getString("name"), getLong("since")) } }
    }

    fun pick(id: String, name: String, on: Boolean) = synchronized(LOCK) {
        val rest = picked().filter { it.id != id }
        val all = if (on) rest + Album(id, name, now() / 1000) else rest
        prefs.edit { putString("albums", JSONArray(all.map { JSONObject().put("id", it.id).put("name", it.name).put("since", it.since) }).toString()) }
    }

    fun waiting() = ids("waiting")
    fun lastSent() = ids("sent")
    private fun ids(key: String) = prefs.getString(key, null).orEmpty().split(',').mapNotNull { it.toLongOrNull() }

    /** Looks for new photos. Returns how many were found by this look. */
    fun scan(): Int = synchronized(LOCK) {
        val albums = picked()
        if (albums.isEmpty() || access() != Access.ALL) return 0
        val from = maxOf(albums.minOf { it.since }, now() / 1000 - WINDOW)
        val photos = query("${Media.DATE_ADDED} >= ?", arrayOf(from.toString()))
        val seen = prefs.getStringSet("seen", null).orEmpty()
        val found = newPhotos(photos, albums, seen)
        val current = albums.mapTo(HashSet()) { it.id }
        prefs.edit {
            // What is older than the window is never looked at again, so it need not be remembered.
            putStringSet("seen", photos.filter { it.album in current }.mapTo(HashSet()) { it.id.toString() })
            putString("waiting", (waiting() + found.map { it.id }).distinct().joinToString(","))
        }
        found.size
    }

    private fun query(where: String, args: Array<String>): List<Photo> {
        val out = ArrayList<Photo>()
        context.contentResolver.query(Media.EXTERNAL_CONTENT_URI, arrayOf(Media._ID, Media.BUCKET_ID, Media.DATE_ADDED), where, args, null)?.use { c ->
            while (c.moveToNext()) out += Photo(c.getLong(0), c.getString(1) ?: continue, c.getLong(2))
        }
        return out
    }

    /** All albums, those that look like slips first. */
    fun albums(): List<AlbumRow> {
        val names = HashMap<String, String>()
        val counts = HashMap<String, Int>()
        context.contentResolver.query(Media.EXTERNAL_CONTENT_URI, arrayOf(Media.BUCKET_ID, Media.BUCKET_DISPLAY_NAME), null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val id = c.getString(0) ?: continue
                names[id] = c.getString(1) ?: "?"
                counts[id] = (counts[id] ?: 0) + 1
            }
        }
        // One that is empty for now stays, or it could not be turned off.
        picked().forEach { names.putIfAbsent(it.id, it.name) }
        return names.map { (id, name) -> AlbumRow(id, name, counts[id] ?: 0) }.sortedWith(compareBy({ !looksLikeSlips(it.name) }, { -it.count }, { it.name }))
    }

    /** The next photos to review, with their copies. Those deleted in the meantime stop waiting, or they would hide the ones after them. */
    fun next(): Pair<List<Long>, List<Uri>> {
        while (true) {
            val ids = waiting().take(BATCH)
            val copies = copies(ids)
            if (ids.isEmpty() || copies.isNotEmpty()) return ids to copies
            handled(ids, sent = false)
        }
    }

    /** Copies of the photos for the browser, which may not read the originals. Those deleted in the meantime are left out. */
    fun copies(ids: List<Long>): List<Uri> = copiesOf(ids.map { ContentUris.withAppendedId(Media.EXTERNAL_CONTENT_URI, it) })
    fun copiesOf(photos: List<Uri>): List<Uri> {
        val dir = File(context.cacheDir, "bills").apply { mkdirs() }
        // The browser may still be reading those of a moment ago.
        dir.listFiles()?.filter { now() - it.lastModified() > 60 * 60 * 1000 }?.forEach { it.delete() }
        return photos.mapIndexedNotNull { i, from ->
            runCatching {
                val type = context.contentResolver.getType(from)
                val file = File(dir, "${from.lastPathSegment?.filter(Char::isDigit)}-$i-${now()}.${MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"}")
                context.contentResolver.openInputStream(from)!!.use { input -> file.outputStream().use { input.copyTo(it) } }
                FileProvider.getUriForFile(context, "${context.packageName}.files", file)
            }.getOrNull()
        }
    }

    fun handled(ids: List<Long>, sent: Boolean) = synchronized(LOCK) {
        prefs.edit {
            putString("waiting", (waiting() - ids.toSet()).joinToString(","))
            if (sent) putString("sent", ids.joinToString(","))
        }
    }

    companion object {
        private val LOCK = Any()
        private const val WINDOW = 3 * 24 * 60 * 60L
        /** At once to Folio. More wait for the next tap. */
        const val BATCH = 10
    }
}

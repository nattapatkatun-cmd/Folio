package folio.app

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The shortcut "scan a slip": Android's photo picker, which needs no permission, and then Folio, which
 * reads the slips and asks before it saves. The web page cannot do this: a browser opens a picker only on a tap.
 */
class ScanActivity : ComponentActivity() {
    private val pick = registerForActivityResult(PickMultipleVisualMedia(Photos.BATCH)) { picked ->
        if (picked.isEmpty()) return@registerForActivityResult finish()
        lifecycleScope.launch {
            // The browser may not read what the picker gave to this app.
            val copies = withContext(Dispatchers.IO) { (application as FolioApp).photos.copiesOf(picked) }
            if (copies.isEmpty()) stop("เปิดรูปไม่ได้ ลองเลือกใหม่") else { startActivity(FolioActivity.share(this@ScanActivity, copies)); finish() }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        hideFromRecents()
        if (savedInstanceState != null) return   // the picker is still open and will answer
        if (online(this)) pick.launch(PickVisualMediaRequest(ImageOnly)) else stop("ไม่มีอินเทอร์เน็ต จึงอ่านสลิปไม่ได้")
    }

    private fun stop(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show()
        finish()
    }
}

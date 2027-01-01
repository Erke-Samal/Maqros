// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
package app.maqros.reader

import android.Manifest
import android.R
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.WindowManager.LayoutParams
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat.Type
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

@InvokeArg
class Bars {
    lateinit var color: String
    lateinit var foot: String
    var dark = false
}

@InvokeArg
class Switch {
    var on = false
}

@InvokeArg
class Light {
    var light = LayoutParams.BRIGHTNESS_OVERRIDE_NONE
}

@InvokeArg
class Turn {
    lateinit var how: String
}

@InvokeArg
class Words {
    lateinit var text: String
}

@InvokeArg
class Sent {
    lateinit var path: String
}

@InvokeArg
class Copy {
    lateinit var uri: String
    lateinit var to: String
}

@InvokeArg
class Speech {
    lateinit var text: String
    lateinit var lang: String
    var rate = 1f
}

@InvokeArg
class Player {
    lateinit var title: String
    lateinit var author: String
    var cover: String? = null
    var color = ""
    var playing = false
    var place: Place? = null
}

/** Seconds inside the chapter of a recording. */
@InvokeArg
class Place {
    var seconds = 0.0
    var length = 0.0
    var rate = 1.0
}

/**
 * What Maqros needs from Android itself, see system.rs.
 *
 * A folder: the reader chooses it, and the core gets its path. Syncthing changes the books folder by itself, so Maqros
 * needs the ordinary files in it. Android gives them only to a program that may work with all files, and it asks the
 * reader about that before the first folder.
 *
 * Books: the reader chooses them one by one, no permission is needed. They can also be in a cloud.
 *
 * Books from other programs, "Open with" and "Share": the page asks for them when it starts and when it hears maqros-file.
 *
 * A voice: the one that the reader has chosen in the settings of Android reads one sentence at a time.
 */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = "files")])
class SystemPlugin(private val activity: Activity) : Plugin(activity) {
    /** The place around the page, under the clock and the buttons of the system, gets the color of the page. */
    @Command
    fun paintBars(invoke: Invoke) {
        val bars = invoke.parseArgs(Bars::class.java)
        activity.runOnUiThread {
            // the page covers the middle, so only the ends of it are seen
            activity.window.decorView.background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, listOf(bars.color, bars.color, bars.foot, bars.foot).map { Color.parseColor(it) }.toIntArray())
            WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
                isAppearanceLightStatusBars = !bars.dark
                isAppearanceLightNavigationBars = !bars.dark
            }
            invoke.resolve()
        }
    }

    /** Nothing but the page: no clock, no buttons. A slide from the edge shows them for a moment. */
    @Command
    fun fullScreen(invoke: Invoke) {
        val on = invoke.parseArgs(Switch::class.java).on
        activity.runOnUiThread {
            WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (on) hide(Type.systemBars()) else show(Type.systemBars())
            }
            (activity as MainActivity).onlyPage = on
            invoke.resolve()
        }
    }

    /** The small window of Google Translate over the page. opened = false: this phone does not have it. */
    @Command
    fun translateText(invoke: Invoke) {
        val words = invoke.parseArgs(Words::class.java).text
        val ask = Intent(Intent.ACTION_PROCESS_TEXT).setType("text/plain")
            .setPackage("com.google.android.apps.translate")
            .putExtra(Intent.EXTRA_PROCESS_TEXT, words)
            .putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true)
        val opened = try {
            activity.startActivity(ask)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
        invoke.resolve(JSObject().put("opened", opened))
    }

    /** The system asks which program gets the picture, and only that one may read it. */
    @Command
    fun sharePicture(invoke: Invoke) {
        val file = File(invoke.parseArgs(Sent::class.java).path)
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).setType("image/jpeg")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(null, uri) // the picture is shown in the window of the system too
        activity.startActivity(Intent.createChooser(send, null))
        invoke.resolve()
    }

    /** The cards go straight to Anki. opened = false: this phone has no program for them. */
    @Command
    fun openDeck(invoke: Invoke) {
        val file = File(invoke.parseArgs(Sent::class.java).path)
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
        val open = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/apkg")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val opened = try {
            activity.startActivity(open)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
        invoke.resolve(JSObject().put("opened", opened))
    }

    /** Only while the window is on the screen, so another program gets nothing of it. */
    @Command
    fun keepScreen(invoke: Invoke) {
        val on = invoke.parseArgs(Switch::class.java).on
        activity.runOnUiThread {
            activity.window.run { if (on) addFlags(LayoutParams.FLAG_KEEP_SCREEN_ON) else clearFlags(LayoutParams.FLAG_KEEP_SCREEN_ON) }
            invoke.resolve()
        }
    }

    /** The page has its own menu for the text of a book, two of them hide the text. */
    @Command
    fun ownMenu(invoke: Invoke) {
        (activity as MainActivity).ownMenu = invoke.parseArgs(Switch::class.java).on
        invoke.resolve()
    }

    /** The lock of turning in the quick settings of the phone is obeyed, except when the reader asks for the side. */
    @Command
    fun turnScreen(invoke: Invoke) {
        val how = invoke.parseArgs(Turn::class.java).how
        activity.runOnUiThread {
            activity.requestedOrientation = when (how) {
                "side" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                "free" -> ActivityInfo.SCREEN_ORIENTATION_USER
                else -> (activity as MainActivity).upright
            }
            invoke.resolve()
        }
    }

    /** Only this window, the light of the phone itself stays as it is. A program needs no permission for that. */
    @Command
    fun screenLight(invoke: Invoke) {
        val wanted = invoke.parseArgs(Light::class.java).light
        activity.runOnUiThread {
            activity.window.run { attributes = attributes.apply { screenBrightness = wanted } }
            invoke.resolve()
        }
    }

    @Command
    fun takeVolumeKeys(invoke: Invoke) {
        val on = invoke.parseArgs(Switch::class.java).on
        activity.runOnUiThread {
            (activity as MainActivity).onVolume = if (on) ::turnPage else null
            invoke.resolve()
        }
    }

    private fun turnPage(direction: Int) {
        page?.evaluateJavascript("window.dispatchEvent(new CustomEvent('maqros-volume', { detail: $direction }))", null)
    }

    private fun color(id: Int) = String.format(Locale.ROOT, "#%06x", activity.getColor(id) and 0xffffff)

    private fun half(bg: Int, text: Int, accent: Int, soft: Int) = JSObject().apply {
        put("bg", color(bg))
        put("text", color(text))
        put("accent", color(accent))
        put("soft", color(soft))
    }

    /** The colors that Android 12 and newer make from the wallpaper, the light ones and the dark ones. */
    @Command
    fun colors(invoke: Invoke) {
        val answer = JSObject()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            answer.put("colors", JSObject().apply {
                put("light", half(R.color.system_neutral1_10, R.color.system_neutral1_900, R.color.system_accent1_600, R.color.system_accent2_100))
                put("dark", half(R.color.system_neutral1_900, R.color.system_neutral1_100, R.color.system_accent1_200, R.color.system_accent2_700))
            })
        }
        invoke.resolve(answer)
    }

    private fun mayUseFiles() =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
        else activity.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == 0

    @Command
    fun pick(invoke: Invoke) {
        if (mayUseFiles()) return choose(invoke)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return requestPermissionForAlias("files", invoke, "allowed")
        val maqros = Uri.parse("package:${activity.packageName}")
        startActivityForResult(invoke, Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, maqros), "returned")
    }

    @PermissionCallback
    fun allowed(invoke: Invoke) = if (mayUseFiles()) choose(invoke) else give(invoke, null)

    @ActivityCallback
    fun returned(invoke: Invoke, @Suppress("UNUSED_PARAMETER") result: ActivityResult) = allowed(invoke)

    private fun choose(invoke: Invoke) =
        startActivityForResult(invoke, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "chosen")

    @ActivityCallback
    fun chosen(invoke: Invoke, result: ActivityResult) {
        val tree = result.data?.data ?: return give(invoke, null)
        // "primary:Books/Maqros" or "1A2B-3C4D:Books" on a memory card
        val (disk, path) = DocumentsContract.getTreeDocumentId(tree).split(":", limit = 2).let { it[0] to it.getOrElse(1) { "" } }
        if (tree.authority != "com.android.externalstorage.documents") {
            return invoke.reject("choose a folder in the memory of this device")
        }
        val root = if (disk == "primary") Environment.getExternalStorageDirectory() else File("/storage", disk)
        give(invoke, File(root, path).path)
    }

    // the type is any: Android does not know fb2 and djvu and would hide them
    @Command
    fun pickBooks(invoke: Invoke) {
        val files = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        startActivityForResult(invoke, files.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), "booksChosen")
    }

    @ActivityCallback
    fun booksChosen(invoke: Invoke, result: ActivityResult) = inBackground(invoke) {
        val several = result.data?.clipData
        val uris = if (several != null) List(several.itemCount) { several.getItemAt(it).uri } else listOfNotNull(result.data?.data)
        val books = JSArray()
        uris.forEach { books.put(describe(it)) }
        JSObject().put("books", books)
    }

    private var page: WebView? = null
    private val opened = mutableListOf<Uri>() // the page did not ask for them yet

    override fun load(webView: WebView) {
        page = webView
        // from the list of the last programs Android starts it with the same book again
        if (activity.intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) keep(activity.intent)
    }

    override fun onNewIntent(intent: Intent) {
        if (keep(intent)) page?.post { page?.evaluateJavascript("window.dispatchEvent(new Event('maqros-file'))", null) }
    }

    private fun keep(intent: Intent): Boolean {
        val uris = when (intent.action) {
            Intent.ACTION_VIEW -> listOf(intent.data)
            Intent.ACTION_SEND -> listOf(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            else -> null
        }
        // another program must not point at the own files of this one, so there are no paths and no own addresses
        val books = uris.orEmpty().filterNotNull().filter { it.scheme == "content" && it.authority?.contains(activity.packageName) == false }
        synchronized(opened) { opened.addAll(books) }
        return books.isNotEmpty()
    }

    @Command
    fun openedBooks(invoke: Invoke) = inBackground(invoke) {
        val uris = synchronized(opened) { opened.toList().also { opened.clear() } }
        val books = JSArray()
        uris.forEach { books.put(describe(it)) }
        JSObject().put("books", books)
    }

    private fun describe(uri: Uri): JSObject {
        val book = JSObject().put("uri", uri.toString()).put("name", uri.lastPathSegment ?: "").put("size", 0L)
        val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        activity.contentResolver.query(uri, columns, null, null, null)?.use {
            if (it.moveToFirst()) {
                if (!it.isNull(0)) book.put("name", it.getString(0))
                if (!it.isNull(1)) book.put("size", it.getLong(1))
            }
        }
        return book
    }

    @Command
    fun copyBook(invoke: Invoke) {
        val copy = invoke.parseArgs(Copy::class.java)
        inBackground(invoke) {
            val from = activity.contentResolver.openInputStream(Uri.parse(copy.uri)) ?: throw IOException("the file is gone")
            from.use { file -> File(copy.to).outputStream().use { file.copyTo(it, 1 shl 20) } }
            JSObject()
        }
    }

    private var voice: TextToSpeech? = null
    private val spoken = ConcurrentHashMap<String, Invoke>() // sentences that wait for their end
    private var sentences = 0

    @Command
    fun say(invoke: Invoke) {
        val speech = invoke.parseArgs(Speech::class.java)
        activity.runOnUiThread {
            val ready = voice
            if (ready != null) return@runOnUiThread speak(ready, speech, invoke)
            var made: TextToSpeech? = null
            made = TextToSpeech(activity) { status ->
                val new = made
                if (status != TextToSpeech.SUCCESS || new == null) {
                    invoke.reject("this language has no voice on this device")
                } else {
                    new.setOnUtteranceProgressListener(ends)
                    voice = new
                    speak(new, speech, invoke)
                }
            }
        }
    }

    private fun speak(voice: TextToSpeech, speech: Speech, invoke: Invoke) {
        if (voice.setLanguage(Locale.forLanguageTag(speech.lang)) < TextToSpeech.LANG_AVAILABLE) {
            return invoke.reject("this language has no voice on this device")
        }
        voice.setSpeechRate(speech.rate)
        val id = "${++sentences}"
        spoken[id] = invoke
        if (voice.speak(speech.text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) ends.onError(id, 0)
    }

    private val ends = object : UtteranceProgressListener() {
        private fun end(id: String?, ended: Boolean) {
            spoken.remove(id ?: return)?.resolve(JSObject().put("ended", ended))
        }

        override fun onStart(id: String?) = Unit
        override fun onDone(id: String?) = end(id, true)
        override fun onStop(id: String?, interrupted: Boolean) = end(id, false)

        @Deprecated("the old name of the next one")
        override fun onError(id: String?) = onError(id, 0)
        override fun onError(id: String?, errorCode: Int) {
            spoken.remove(id ?: return)?.reject("this language has no voice on this device")
        }
    }

    @Command
    fun hush(invoke: Invoke) {
        activity.runOnUiThread {
            voice?.stop()
            invoke.resolve()
        }
    }

    @Command
    fun showPlayer(invoke: Invoke) {
        val player = invoke.parseArgs(Player::class.java)
        activity.runOnUiThread {
            PlayerService.tell = { what, seconds ->
                page?.post { page?.evaluateJavascript("window.dispatchEvent(new CustomEvent('maqros-player', { detail: { what: '$what', seconds: $seconds } }))", null) }
            }
            try {
                PlayerService.show(activity, Playing(player.title, player.author, player.cover, player.playing, player.place, player.color))
                invoke.resolve()
            } catch (error: IllegalStateException) { // Android lets nobody begin in the background
                invoke.reject(error.message ?: "the player can not be shown")
            }
        }
    }

    @Command
    fun hidePlayer(invoke: Invoke) {
        activity.runOnUiThread {
            PlayerService.hide()
            invoke.resolve()
        }
    }

    // the window must not wait for a disk or a cloud
    private fun inBackground(invoke: Invoke, work: () -> JSObject) {
        thread {
            try {
                invoke.resolve(work())
            } catch (error: Exception) {
                invoke.reject(error.message ?: "the file can not be read")
            }
        }
    }

    private fun give(invoke: Invoke, path: String?) = invoke.resolve(JSObject().put("path", path))
}

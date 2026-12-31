// SPDX-License-Identifier: AGPL-3.0-or-later
package app.maqros.reader

import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type

class MainActivity : TauriActivity() {
    /** 1 = volume down, -1 = up. null = the buttons change the sound as usual, see takeVolumeKeys in SystemPlugin.kt */
    var onVolume: ((Int) -> Unit)? = null

    /** The bars of the system are hidden, their place belongs to the page. */
    var onlyPage = false
        set(on) {
            field = on
            ViewCompat.requestApplyInsets(findViewById(android.R.id.content))
        }

    /** A phone is held upright, a tablet on any side. */
    val upright
        get() = if (resources.configuration.smallestScreenWidthDp < 600) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_USER

    private var page: WebView? = null
    private var inFront = false

    /**
     * A page that nobody sees falls asleep, and the player with it: no next chapter, no buttons of headphones.
     * So while the player is on the page does not hear that the screen is dark.
     */
    private val frame by lazy {
        object : FrameLayout(this) {
            private var seen = View.VISIBLE

            override fun dispatchWindowVisibilityChanged(visibility: Int) {
                seen = visibility
                refresh()
            }

            fun refresh() = super.dispatchWindowVisibilityChanged(if (PlayerService.isOn) View.VISIBLE else seen)
        }
    }

    // the engine puts its page here
    override fun setContentView(view: View?) {
        if (view !is WebView) return super.setContentView(view)
        page = view
        frame.addView(view)
        super.setContentView(frame)
        PlayerService.changed = {
            if (!PlayerService.isOn && !inFront) view.onPause()
            frame.refresh()
        }
    }

    override fun onResume() {
        inFront = true
        super.onResume()
    }

    override fun onPause() {
        inFront = false
        super.onPause()
        if (PlayerService.isOn) page?.onResume()
    }

    override fun onDestroy() {
        PlayerService.changed = {}
        super.onDestroy()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        // no pale strip of the system over the color of the page
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
        super.onCreate(savedInstanceState)
        requestedOrientation = upright // the page asks for another one, see turnScreen in SystemPlugin.kt
        // the page never goes under the clock, the camera or the keyboard
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
            // an old Android still counts the hidden bars
            val bars = if (onlyPage) 0 else Type.systemBars()
            val taken = bars or Type.displayCutout() or Type.ime()
            insets.getInsets(taken).run { view.setPadding(left, top, right, bottom) }
            WindowInsetsCompat.CONSUMED
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val direction = when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_DOWN -> 1
            KeyEvent.KEYCODE_VOLUME_UP -> -1
            else -> 0
        }
        val turn = onVolume
        if (direction == 0 || turn == null) return super.dispatchKeyEvent(event)
        // a held button repeats itself, one press is one page
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) turn(direction)
        return true
    }
}

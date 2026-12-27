// SPDX-License-Identifier: AGPL-3.0-or-later
package app.maqros.reader

import android.os.Build
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type

class MainActivity : TauriActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        // no pale strip of the system over the color of the page
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
        super.onCreate(savedInstanceState)
        // the page never goes under the clock, the camera or the keyboard
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
            val taken = Type.systemBars() or Type.displayCutout() or Type.ime()
            insets.getInsets(taken).run { view.setPadding(left, top, right, bottom) }
            WindowInsetsCompat.CONSUMED
        }
    }
}

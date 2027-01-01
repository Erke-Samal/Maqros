// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
package app.maqros.reader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager

private const val CHANNEL = "player"
private const val NOTE = 1
private const val RATE = 8000 // of the silence
private const val COVER = 512 // pixels, a bigger one is too heavy for a notification
private const val LONGEST = 70 * 60 * 1000L // the page stops the voice after an hour without a press
private const val RENEW = 30 * 60 * 1000L // a recording has no such end

class Playing(val title: String, val author: String, val cover: String?, val playing: Boolean, val place: Place? = null, val color: String = "")

/**
 * Reading aloud or an audiobook as a player: the lock screen, headphones, a watch. It also keeps Maqros alive while the screen is dark.
 * It only shows and listens, the page decides, see usePlayer.js. All of it runs in the thread of the window.
 */
class PlayerService : Service() {
    companion object {
        /** Gets play, pause, next, previous, stop, or to with the seconds inside the chapter. */
        var tell: (String, Double?) -> Unit = { _, _ -> }
        /** The player came or went. */
        var changed: () -> Unit = {}
        val isOn get() = now != null
        private var now: Playing? = null
            set(value) {
                val was = isOn
                field = value
                if (was != isOn) changed()
            }
        private var running: PlayerService? = null

        fun show(context: Context, playing: Playing) {
            now = playing
            val service = running
            if (service != null) return service.update(playing)
            val intent = Intent(context, PlayerService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        }

        /** A service that is only starting sees the null and ends itself: Android does not forgive one that never showed itself. */
        fun hide() {
            now = null
            running?.stopSelf()
        }
    }

    private lateinit var session: MediaSession
    private lateinit var audio: AudioManager
    private lateinit var silence: AudioTrack
    private lateinit var awake: PowerManager.WakeLock
    private var focus: AudioFocusRequest? = null
    private var hasFocus = false
    private var interrupted = false // by a call: it goes on after it
    private var listens = false
    private val clock = Handler(Looper.getMainLooper())
    private val renew = object : Runnable {
        override fun run() {
            awake.acquire(LONGEST)
            clock.postDelayed(this, RENEW)
        }
    }
    private var cover: Pair<String, Bitmap?>? = null

    private val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()

    private val focusChanged = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> if (interrupted) {
                interrupted = false
                tell("play", null)
            }
            AudioManager.AUDIOFOCUS_LOSS -> {
                hasFocus = false
                interrupted = false
                tell("pause", null)
            }
            // words can not be understood under another sound, so quieter is not enough
            else -> if (now?.playing == true) {
                interrupted = true
                tell("pause", null)
            }
        }
    }

    /** The headphones were pulled out. */
    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = tell("pause", null)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        audio = getSystemService(AudioManager::class.java)
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "maqros:player").apply { setReferenceCounted(false) }
        session = MediaSession(this, "Maqros").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = tell("play", null)
                override fun onPause() = tell("pause", null)
                override fun onSkipToNext() = tell("next", null)
                override fun onSkipToPrevious() = tell("previous", null)
                override fun onStop() = tell("stop", null)
                override fun onSeekTo(pos: Long) = tell("to", pos / 1000.0)
            })
            isActive = true
        }
        // buttons of headphones go to the program that made a sound last, and the voice belongs to another one
        silence = AudioTrack.Builder()
            .setAudioAttributes(sound)
            .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(RATE * 2)
            .build()
        silence.write(ShortArray(RATE), 0, RATE)
        silence.setLoopPoints(0, RATE, -1)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(CHANNEL, getString(R.string.player), NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val pressed = intent?.action
        if (pressed != null && running != null) {
            tell(pressed, null)
            return START_NOT_STICKY
        }
        val playing = now
        val note = note(playing ?: Playing("", "", null, false))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(NOTE, note)
        if (playing == null) {
            stopSelf()
        } else {
            running = this
            update(playing)
        }
        return START_NOT_STICKY // without the page there is nothing to read
    }

    private fun update(playing: Playing) {
        val about = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, playing.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, playing.author)
        picture(playing.cover)?.let { about.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it) }
        val place = playing.place
        if (place != null) about.putLong(MediaMetadata.METADATA_KEY_DURATION, (place.length * 1000).toLong())
        session.setMetadata(about.build())
        var can = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP
        if (place != null) can = can or PlaybackState.ACTION_SEEK_TO
        val state = if (playing.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        val at = place?.let { (it.seconds * 1000).toLong() } ?: PlaybackState.PLAYBACK_POSITION_UNKNOWN
        session.setPlaybackState(PlaybackState.Builder().setActions(can).setState(state, at, place?.rate?.toFloat() ?: 1f).build())
        getSystemService(NotificationManager::class.java).notify(NOTE, note(playing))
        if (playing.playing) sound(place != null) else quiet()
    }

    /** A recording sounds in the page itself, so the browser asks for the focus and hears about calls. */
    private fun sound(isRecording: Boolean) {
        interrupted = false
        clock.removeCallbacks(renew)
        if (isRecording) renew.run() else awake.acquire(LONGEST)
        if (!listens) registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        listens = true
        if (isRecording) {
            silence.pause()
            if (hasFocus) leaveFocus()
            return
        }
        silence.play()
        if (!hasFocus) hasFocus = askFocus() == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (!hasFocus) tell("pause", null) // a call is going on
    }

    private fun quiet() {
        silence.pause()
        clock.removeCallbacks(renew)
        if (awake.isHeld) awake.release()
        if (listens) unregisterReceiver(noisy)
        listens = false
        if (hasFocus && !interrupted) leaveFocus() // after a call Android gives it back only to one that has kept it
    }

    @Suppress("DEPRECATION") // the old way is for Android 7
    private fun askFocus(): Int {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return audio.requestAudioFocus(focusChanged, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(sound).setWillPauseWhenDucked(true).setOnAudioFocusChangeListener(focusChanged).build()
        focus = request
        return audio.requestAudioFocus(request)
    }

    @Suppress("DEPRECATION")
    private fun leaveFocus() {
        hasFocus = false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) audio.abandonAudioFocus(focusChanged) else focus?.let { audio.abandonAudioFocusRequest(it) }
    }

    private fun picture(path: String?): Bitmap? {
        if (path == null) return null
        cover?.let { (old, bitmap) -> if (old == path) return bitmap }
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, size)
        val options = BitmapFactory.Options().apply {
            inSampleSize = 1
            while (maxOf(size.outWidth, size.outHeight) / inSampleSize > COVER) inSampleSize *= 2
        }
        return BitmapFactory.decodeFile(path, options).also { cover = path to it }
    }

    private fun note(playing: Playing): Notification {
        @Suppress("DEPRECATION")
        val note = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
        return note
            .setSmallIcon(R.drawable.ic_player)
            .setContentTitle(playing.title)
            .setContentText(playing.author)
            .setLargeIcon(picture(playing.cover))
            .apply { runCatching { Color.parseColor(playing.color) }.onSuccess { setColor(it) } } // of the theme
            .setContentIntent(open)
            .setDeleteIntent(press("stop"))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .addAction(button(android.R.drawable.ic_media_previous, R.string.player_previous, "previous"))
            .addAction(if (playing.playing) button(android.R.drawable.ic_media_pause, R.string.player_pause, "pause") else button(android.R.drawable.ic_media_play, R.string.player_play, "play"))
            .addAction(button(android.R.drawable.ic_media_next, R.string.player_next, "next"))
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    private fun button(icon: Int, name: Int, what: String) =
        Notification.Action.Builder(Icon.createWithResource(this, icon), getString(name), press(what)).build()

    private fun press(what: String): PendingIntent =
        PendingIntent.getService(this, 0, Intent(this, PlayerService::class.java).setAction(what), PendingIntent.FLAG_IMMUTABLE)

    /** Maqros was thrown out of the list of programs. */
    override fun onTaskRemoved(rootIntent: Intent?) = hide()

    override fun onDestroy() {
        running = null
        quiet()
        if (hasFocus) leaveFocus()
        silence.release()
        session.release()
        super.onDestroy()
    }
}

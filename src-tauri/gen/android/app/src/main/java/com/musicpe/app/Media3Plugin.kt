package com.musicpe.app

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.common.util.concurrent.ListenableFuture
import java.io.File

@TauriPlugin
class Media3Plugin(private val activity: Activity) : Plugin(activity) {

    companion object {
        @Volatile
        var activeWebView: WebView? = null
    }

    @InvokeArg
    data class LoadArgs(
        var url: String = "",
        var title: String = "",
        var artist: String = "",
        var album: String? = null,
        var coverUrl: String? = null,
        var durationMs: Long = 0L,
        var autoplay: Boolean = true,
        var loopOne: Boolean = false,
        var volume: Float = 1f
    )

    @InvokeArg
    data class SeekArgs(
        var positionMs: Long = 0L
    )

    @InvokeArg
    data class VolumeArgs(
        var volume: Float = 1f
    )

    @InvokeArg
    data class LoopArgs(
        var loopOne: Boolean = false
    )

    @InvokeArg
    data class StatusBarArgs(
        var lightIcons: Boolean = false
    )

    @InvokeArg
    data class InstallApkArgs(
        var path: String = ""
    )

    private var webView: WebView? = null
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val pendingActions = mutableListOf<(MediaController) -> Unit>()
    private var fallbackDurationMs: Long = 0L
    private var fallbackVolume: Float = 1f
    private var fallbackLoopOne: Boolean = false

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) {
                startTicker()
            } else {
                stopTicker()
            }
            emitState(controller)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED) {
                stopTicker()
                emitEvent(JSObject().apply { put("type", "ended") })
            } else {
                emitState(controller)
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            stopTicker()
            emitEvent(JSObject().apply {
                put("type", "error")
                put("message", error.message ?: error.errorCodeName)
            })
        }
    }

    private val ticker = object : Runnable {
        override fun run() {
            val ctrl = controller
            if (ctrl == null || !ctrl.isPlaying) {
                return
            }
            emitState(ctrl)
            mainHandler.postDelayed(this, 500L)
        }
    }

    override fun load(webView: WebView) {
        this.webView = webView
        activeWebView = webView

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            mainHandler.post {
                ActivityCompat.requestPermissions(
                    activity,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    1001
                )
            }
        }

        Media3PlaybackService.onControl = { action ->
            emitEvent(JSObject().apply {
                put("type", "control")
                put("action", action)
            })
        }

        val appContext = activity.applicationContext
        val sessionToken = SessionToken(
            appContext,
            ComponentName(appContext, Media3PlaybackService::class.java)
        )
        val future = MediaController.Builder(appContext, sessionToken).buildAsync()
        controllerFuture = future
        future.addListener({
            try {
                val ctrl = future.get()
                controller = ctrl
                ctrl.addListener(playerListener)
                val queued = pendingActions.toList()
                pendingActions.clear()
                for (action in queued) {
                    action(ctrl)
                }
                if (ctrl.isPlaying) {
                    startTicker()
                }
                emitState(ctrl)
            } catch (e: Exception) {
                emitEvent(JSObject().apply {
                    put("type", "error")
                    put("message", e.message ?: "MediaController connection failed")
                })
            }
        }, ContextCompat.getMainExecutor(appContext))
    }

    @Command
    fun load(invoke: Invoke) {
        val args = invoke.parseArgs(LoadArgs::class.java)
        withController { ctrl ->
            fallbackDurationMs = args.durationMs
            fallbackVolume = args.volume
            fallbackLoopOne = args.loopOne

            val metadataBuilder = MediaMetadata.Builder()
                .setTitle(args.title)
                .setArtist(args.artist)
                .setAlbumTitle(args.album)
            val safeCover = args.coverUrl?.trim()?.takeIf { it.isNotEmpty() }?.let { raw ->
                if (raw.startsWith("http://") && !raw.startsWith("http://127.0.0.1")) {
                    "https://" + raw.removePrefix("http://")
                } else {
                    raw
                }
            }
            if (safeCover != null) {
                metadataBuilder.setArtworkUri(Uri.parse(safeCover))
            }

            val item = MediaItem.Builder()
                .setUri(args.url)
                .setMediaMetadata(metadataBuilder.build())
                .build()

            ctrl.setMediaItem(item)
            ctrl.repeatMode = if (args.loopOne) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
            ctrl.volume = args.volume.coerceIn(0f, 1f)
            ctrl.prepare()
            ctrl.playWhenReady = args.autoplay
            invoke.resolve()
        }
    }

    @Command
    fun play(invoke: Invoke) {
        withController { ctrl ->
            ctrl.play()
            invoke.resolve()
        }
    }

    @Command
    fun pause(invoke: Invoke) {
        withController { ctrl ->
            ctrl.pause()
            invoke.resolve()
        }
    }

    @Command
    fun seek(invoke: Invoke) {
        val args = invoke.parseArgs(SeekArgs::class.java)
        withController { ctrl ->
            ctrl.seekTo(args.positionMs.coerceAtLeast(0L))
            emitState(ctrl)
            invoke.resolve()
        }
    }

    @Command
    fun setVolume(invoke: Invoke) {
        val args = invoke.parseArgs(VolumeArgs::class.java)
        fallbackVolume = args.volume.coerceIn(0f, 1f)
        withController { ctrl ->
            ctrl.volume = args.volume.coerceIn(0f, 1f)
            invoke.resolve()
        }
    }

    @Command
    fun setLoop(invoke: Invoke) {
        val args = invoke.parseArgs(LoopArgs::class.java)
        fallbackLoopOne = args.loopOne
        withController { ctrl ->
            ctrl.repeatMode = if (args.loopOne) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
            invoke.resolve()
        }
    }

    @Command
    fun setStatusBarStyle(invoke: Invoke) {
        val args = invoke.parseArgs(StatusBarArgs::class.java)
        mainHandler.post {
            val insets = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            insets.isAppearanceLightStatusBars = !args.lightIcons
            insets.isAppearanceLightNavigationBars = !args.lightIcons
            invoke.resolve()
        }
    }

    @Command
    fun installApk(invoke: Invoke) {
        val args = invoke.parseArgs(InstallApkArgs::class.java)
        val file = File(args.path)
        if (!file.exists()) {
            invoke.reject("安装包文件不存在")
            return
        }
        val appContext = activity.applicationContext
        mainHandler.post {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    !activity.packageManager.canRequestPackageInstalls()
                ) {
                    activity.startActivity(
                        Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:${activity.packageName}")
                        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                    invoke.resolve(JSObject().apply {
                        put("status", "permission_required")
                        put("message", "请先开启“允许安装未知应用”，开启后再次点击安装")
                    })
                    return@post
                }
                val uri = FileProvider.getUriForFile(
                    appContext,
                    "${appContext.packageName}.fileprovider",
                    file
                )
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "application/vnd.android.package-archive")
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                }
                activity.startActivity(intent)
                invoke.resolve(JSObject().apply {
                    put("status", "installing")
                    put("message", "正在调起系统安装程序")
                })
            } catch (e: Exception) {
                invoke.reject(e.message ?: "无法调起安装程序")
            }
        }
    }

    @Command
    fun getState(invoke: Invoke) {
        mainHandler.post {
            val ctrl = controller
            val payload = JSObject().apply {
                put("isPlaying", ctrl?.isPlaying ?: false)
                put("positionMs", ctrl?.currentPosition?.coerceAtLeast(0L) ?: 0L)
                put("durationMs", durationOf(ctrl))
                put("volume", (ctrl?.volume ?: fallbackVolume).toDouble())
                put(
                    "loopOne",
                    if (ctrl != null) ctrl.repeatMode == Player.REPEAT_MODE_ONE else fallbackLoopOne
                )
            }
            invoke.resolve(payload)
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        stopTicker()
        Media3PlaybackService.onControl = null
        if (activeWebView === webView) {
            activeWebView = null
        }
        webView = null
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        controller = null
        pendingActions.clear()
    }

    private fun withController(block: (MediaController) -> Unit) {
        mainHandler.post {
            val ctrl = controller
            if (ctrl != null) {
                block(ctrl)
            } else {
                pendingActions.add(block)
            }
        }
    }

    private fun durationOf(ctrl: MediaController?): Long {
        val duration = ctrl?.duration ?: 0L
        return if (duration > 0L) duration else fallbackDurationMs
    }

    private fun emitState(ctrl: MediaController?) {
        val payload = JSObject().apply {
            put("type", "state")
            put("isPlaying", ctrl?.isPlaying ?: false)
            put("positionMs", ctrl?.currentPosition?.coerceAtLeast(0L) ?: 0L)
            put("durationMs", durationOf(ctrl))
        }
        emitEvent(payload)
    }

    private fun emitEvent(payload: JSObject) {
        mainHandler.post {
            webView?.evaluateJavascript(
                "window.__musicpeNativeAudio && window.__musicpeNativeAudio($payload)",
                null
            )
        }
    }

    private fun startTicker() {
        mainHandler.removeCallbacks(ticker)
        mainHandler.postDelayed(ticker, 500L)
    }

    private fun stopTicker() {
        mainHandler.removeCallbacks(ticker)
    }
}

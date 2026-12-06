package site.anisuba.whizyhome

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import java.io.File

/**
 * Menjaga proses panel tetap hidup setelah aplikasi ditinggalkan.
 * Proses Node dijalankan lewat linker64 karena Android 10+ melarang exec
 * langsung dari folder data aplikasi.
 */
class PanelService : Service() {
    companion object {
        const val ACTION_START = "site.anisuba.whizyhome.START"
        const val ACTION_STOP = "site.anisuba.whizyhome.STOP"
        const val EXTRA_PORT = "port"
        const val PREFS = "whizyhome"
        const val KEY_AUTOSTART = "autostart"
        const val KEY_PORT = "port"

        private const val CHANNEL_ID = "panel"
        private const val NOTIFICATION_ID = 42

        @Volatile
        var running: Boolean = false
            private set

        @Volatile
        var lastExitCode: Int? = null
            private set

        fun logFile(context: Context): File {
            val dir = File(context.filesDir, "runtime/logs")
            if (!dir.exists()) dir.mkdirs()
            return File(dir, "panel.log")
        }

        fun tail(context: Context, lines: Int = 200): String {
            val file = logFile(context)
            if (!file.exists()) return ""
            val all = file.readLines()
            return all.takeLast(lines).joinToString("\n")
        }
    }

    private var process: Process? = null
    private var reader: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopPanel()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val port = intent.getIntExtra(EXTRA_PORT, 8090)
                startForeground(NOTIFICATION_ID, buildNotification(port))
                if (process == null) startPanel(port)
                return START_STICKY
            }
        }
        return START_NOT_STICKY
    }

    private fun startPanel(port: Int) {
        val root = File(filesDir, "runtime")
        val prefix = File(root, "prefix")
        val usr = File(prefix, "usr")
        val home = File(prefix, "home")
        val tmp = File(root, "tmp")
        if (!tmp.exists()) tmp.mkdirs()

        val node = File(usr, "bin/node")
        val server = File(home, "whizyhome/server.js")
        if (!node.exists() || !server.exists()) {
            append("runtime belum lengkap: ${node.path} / ${server.path}")
            return
        }

        val command = listOf(
            "/system/bin/linker64",
            node.path,
            server.path,
        )

        val builder = ProcessBuilder(command)
        builder.directory(home)
        builder.redirectErrorStream(true)
        val env = builder.environment()
        env.clear()
        env["HOME"] = home.path
        env["PWD"] = home.path
        env["TMPDIR"] = tmp.path
        env["PATH"] = "${usr.path}/bin:/system/bin:/system/xbin"
        env["LD_LIBRARY_PATH"] = "${usr.path}/lib"
        env["WHIZY_HOME"] = File(home, ".whizyhome").path
        env["WHIZY_PORT"] = port.toString()
        // 0.0.0.0 supaya panel bisa dibuka dari HP lain di WiFi yang sama.
        env["WHIZY_HOST"] = "0.0.0.0"

        val log = logFile(this)
        if (log.exists() && log.length() > 1_000_000) log.delete()
        append("--- mulai panel port $port ---")

        try {
            val child = builder.start()
            process = child
            running = true
            lastExitCode = null

            reader = Thread {
                child.inputStream.bufferedReader().useLines { lines ->
                    lines.forEach { line -> append(line) }
                }
            }.also { it.start() }

            Thread {
                val code = child.waitFor()
                append("--- panel berhenti kode $code ---")
                running = false
                lastExitCode = code
                process = null
                stopSelf()
            }.start()
        } catch (error: Exception) {
            append("gagal menjalankan panel: ${error.message}")
            running = false
        }
    }

    private fun append(line: String) {
        try {
            logFile(this).appendText("$line\n")
        } catch (_: Exception) {
            // log bukan hal kritis
        }
    }

    private fun stopPanel() {
        running = false
        process?.let { child ->
            child.destroy()
            Thread {
                Thread.sleep(1500)
                if (child.isAlive) child.destroyForcibly()
            }.start()
        }
        process = null
    }

    private fun buildNotification(port: Int): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Panel WhizyHome",
                NotificationManager.IMPORTANCE_LOW,
            )
            channel.description = "Menjaga panel tetap berjalan di latar belakang."
            manager.createNotificationChannel(channel)
        }

        val intent = Intent(this, MainActivity::class.java)
        val pending = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("WhizyHome")
            .setContentText("Panel berjalan di port $port")
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentIntent(pending)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        stopPanel()
        super.onDestroy()
    }
}

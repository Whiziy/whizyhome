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

    override fun onCreate() {
        super.onCreate()
        // Service bisa dibuat ulang Android setelah dibunuh; node mungkin masih hidup.
        if (findPanelPids().isNotEmpty()) running = true
    }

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
                // repair() mengekstrak ~2100 file; jangan di main thread.
                Thread {
                    if (process == null) startPanel(port)
                }.start()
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

        // Dependensi panel bisa hilang pada instalasi lama. Lengkapi diam-diam
        // supaya panel tidak mati dengan ERR_MODULE_NOT_FOUND.
        try {
            RuntimeInstaller.repair(this)
        } catch (error: Exception) {
            append("gagal menyiapkan dependensi: ${error.message}")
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

        // Sisa proses dari service yang di-recreate Android: matikan dulu,
        // kalau tidak port 8090 sudah dipakai dan panel baru langsung mati.
        val stale = findPanelPids()
        if (stale.isNotEmpty()) {
            append("--- mematikan panel lama: ${stale.joinToString()} ---")
            for (pid in stale) killPid(pid, force = false)
            Thread.sleep(1200)
            for (pid in findPanelPids()) killPid(pid, force = true)
        }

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
                Thread.sleep(1200)
                if (child.isAlive) child.destroyForcibly()
            }.start()
        }
        // Service bisa dibuat ulang Android; `process` null padahal node masih hidup.
        val pids = findPanelPids()
        for (pid in pids) killPid(pid, force = false)
        Thread {
            Thread.sleep(1200)
            for (pid in findPanelPids()) killPid(pid, force = true)
        }.start()
        process = null
    }

    /** Cari proses node panel lewat /proc, tanpa butuh pid dari Process. */
    private fun findPanelPids(): List<Int> {
        val uid = android.os.Process.myUid()
        val result = ArrayList<Int>()
        val procs = File("/proc").listFiles() ?: return result
        for (dir in procs) {
            val pid = dir.name.toIntOrNull() ?: continue
            if (pid == android.os.Process.myPid()) continue
            try {
                val cmdline = File(dir, "cmdline").readText().replace('\u0000', ' ')
                if (!cmdline.contains("whizyhome/server.js")) continue
                val status = File(dir, "status").readText()
                if (!status.contains("Uid:\t$uid")) continue
                result.add(pid)
            } catch (_: Exception) {
            }
        }
        return result
    }

    private fun killPid(pid: Int, force: Boolean) {
        try {
            android.os.Process.sendSignal(pid, if (force) android.os.Process.SIGNAL_KILL else 15)
        } catch (_: Exception) {
        }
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

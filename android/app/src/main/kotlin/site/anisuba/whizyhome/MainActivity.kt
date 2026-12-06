package site.anisuba.whizyhome

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()

    private lateinit var controlPanel: View
    private lateinit var webView: WebView
    private lateinit var statusPill: TextView
    private lateinit var installNote: TextView
    private lateinit var installProgress: ProgressBar
    private lateinit var installButton: Button
    private lateinit var startButton: Button
    private lateinit var stopButton: Button
    private lateinit var portInput: EditText
    private lateinit var autostartSwitch: Switch
    private lateinit var logView: TextView

    private var installing = false
    private var webLoaded = false
    private var ticker: Runnable? = null
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, true)
        setContentView(R.layout.activity_main)

        controlPanel = findViewById(R.id.control_panel)
        webView = findViewById(R.id.web_view)
        statusPill = findViewById(R.id.status_pill)
        installNote = findViewById(R.id.install_note)
        installProgress = findViewById(R.id.install_progress)
        installButton = findViewById(R.id.install_button)
        startButton = findViewById(R.id.start_button)
        stopButton = findViewById(R.id.stop_button)
        portInput = findViewById(R.id.port_input)
        autostartSwitch = findViewById(R.id.autostart_switch)
        logView = findViewById(R.id.log_view)

        val prefs = getSharedPreferences(PanelService.PREFS, MODE_PRIVATE)
        portInput.setText(prefs.getInt(PanelService.KEY_PORT, 8090).toString())
        autostartSwitch.isChecked = prefs.getBoolean(PanelService.KEY_AUTOSTART, false)

        configureWebView()

        installButton.setOnClickListener { install() }
        startButton.setOnClickListener { startPanel() }
        stopButton.setOnClickListener { stopPanel() }
        findViewById<Button>(R.id.log_button).setOnClickListener { refreshLog() }

        autostartSwitch.setOnCheckedChangeListener { _, checked ->
            val port = portInput.text.toString().toIntOrNull() ?: 8090
            prefs.edit()
                .putBoolean(PanelService.KEY_AUTOSTART, checked)
                .putInt(PanelService.KEY_PORT, port)
                .apply()
        }

        refreshState()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == "127.0.0.1" || url.host == "localhost") return false
                startActivity(Intent(Intent.ACTION_VIEW, url))
                return true
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshState()
        startTicker()
    }

    override fun onPause() {
        stopTicker()
        super.onPause()
    }

    /** Panel bisa mati sendiri; status di layar harus ikut berubah. */
    private fun startTicker() {
        stopTicker()
        val runnable = object : Runnable {
            override fun run() {
                if (!installing) refreshState()
                handler.postDelayed(this, 2500)
            }
        }
        ticker = runnable
        handler.postDelayed(runnable, 2500)
    }

    private fun stopTicker() {
        ticker?.let { handler.removeCallbacks(it) }
        ticker = null
    }

    private fun refreshState() {
        val installed = RuntimeInstaller.isInstalled(this)
        if (installed) {
            installNote.text = "Runtime terpasang."
        } else {
            installNote.text = missingRuntime()
        }
        installButton.isEnabled = !installed && !installing
        installButton.text = if (installed) "Runtime siap" else "Pasang runtime"

        startButton.isEnabled = installed && !installing
        stopButton.isEnabled = PanelService.running

        if (PanelService.running) {
            val port = currentPort()
            val ip = lanIp()
            statusPill.text = if (ip != null) "$ip:$port" else "port $port"
            showWeb(port)
        } else {
            statusPill.text = "berhenti"
            webLoaded = false
            webView.visibility = View.GONE
            controlPanel.visibility = View.VISIBLE
        }
        refreshLog()
    }

    /** Sebut file mana yang kurang supaya tidak bingung "belum terpasang". */
    private fun missingRuntime(): String {
        val usr = RuntimeInstaller.usr(this)
        val panel = RuntimeInstaller.panelDir(this)
        val missing = buildList {
            if (!java.io.File(usr, "bin/node").exists()) add("node")
            if (!java.io.File(panel, "server.js").exists()) add("kode panel")
            if (!java.io.File(panel, "node_modules/fastify/package.json").exists()) add("dependensi")
        }
        return if (missing.isEmpty()) {
            "Runtime belum terpasang."
        } else {
            "Runtime belum terpasang. Kurang: ${missing.joinToString(", ")}."
        }
    }

    private fun currentPort(): Int {
        val prefs = getSharedPreferences(PanelService.PREFS, MODE_PRIVATE)
        return prefs.getInt(PanelService.KEY_PORT, 8090)
    }

    /** Alamat HP di WiFi, dipakai untuk membuka panel dari perangkat lain. */
    private fun lanIp(): String? {
        try {
            val interfaces = java.net.NetworkInterface.getNetworkInterfaces()
            for (network in interfaces) {
                if (!network.isUp || network.isLoopback) continue
                for (address in network.inetAddresses) {
                    if (address is java.net.Inet4Address && !address.isLoopbackAddress) {
                        return address.hostAddress
                    }
                }
            }
        } catch (_: Exception) {
        }
        return null
    }

    private fun install() {
        if (installing) return
        installing = true
        installProgress.visibility = View.VISIBLE
        installProgress.progress = 0
        installButton.isEnabled = false

        executor.execute {
            try {
                RuntimeInstaller.install(this) { label, ratio ->
                    runOnUiThread {
                        installNote.text = label
                        installProgress.progress = (ratio * 100).toInt().coerceIn(0, 100)
                    }
                }
                runOnUiThread {
                    installing = false
                    Toast.makeText(this, "Runtime siap", Toast.LENGTH_SHORT).show()
                    refreshState()
                }
            } catch (error: Exception) {
                runOnUiThread {
                    installing = false
                    installNote.text = "Gagal: ${error.message}"
                    installProgress.visibility = View.GONE
                    installButton.isEnabled = true
                }
            }
        }
    }

    private fun startPanel() {
        val port = portInput.text.toString().toIntOrNull() ?: 8090
        getSharedPreferences(PanelService.PREFS, MODE_PRIVATE).edit()
            .putInt(PanelService.KEY_PORT, port)
            .apply()

        statusPill.text = "menyalakan…"
        val intent = Intent(this, PanelService::class.java).apply {
            action = PanelService.ACTION_START
            putExtra(PanelService.EXTRA_PORT, port)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent) else startService(intent)

        executor.execute {
            // repair() mengekstrak ribuan file; jangan di main thread.
            try {
                RuntimeInstaller.repair(this)
            } catch (_: Exception) {
            }
            val up = waitForPanel(port)
            runOnUiThread {
                if (up) {
                    refreshState()
                } else {
                    statusPill.text = "gagal"
                    Toast.makeText(this, "Panel tidak merespons. Cek log di bawah.", Toast.LENGTH_LONG).show()
                    refreshState()
                }
            }
        }
    }

    private fun stopPanel() {
        stopButton.isEnabled = false
        statusPill.text = "menghentikan…"
        try {
            // startService, bukan startForegroundService: ACTION_STOP tidak
            // memanggil startForeground() dan Android 12+ akan membunuh app.
            startService(Intent(this, PanelService::class.java).apply { action = PanelService.ACTION_STOP })
        } catch (error: Exception) {
            Toast.makeText(this, "Gagal menghentikan: ${error.message}", Toast.LENGTH_LONG).show()
        }

        executor.execute {
            // Tunggu proses benar-benar mati, jangan cuma tidur 600 ms.
            var waited = 0
            while (PanelService.running && waited < 4000) {
                Thread.sleep(200)
                waited += 200
            }
            runOnUiThread {
                if (PanelService.running) {
                    Toast.makeText(this, "Panel masih berjalan. Coba lagi.", Toast.LENGTH_LONG).show()
                }
                refreshState()
            }
        }
    }

    private fun waitForPanel(port: Int): Boolean {
        repeat(60) {
            try {
                val connection = java.net.URL("http://127.0.0.1:$port/api/health").openConnection() as java.net.HttpURLConnection
                connection.connectTimeout = 500
                connection.readTimeout = 500
                val code = connection.responseCode
                connection.disconnect()
                if (code == 200) return true
            } catch (_: Exception) {
            }
            Thread.sleep(500)
        }
        return false
    }

    private fun showWeb(port: Int) {
        controlPanel.visibility = View.GONE
        webView.visibility = View.VISIBLE
        val url = "http://127.0.0.1:$port/"
        // Jangan reload tiap tick: user sudah pindah ke /login.html atau
        // halaman lain, memuat ulang root akan melempar mereka keluar.
        if (!webLoaded) {
            webLoaded = true
            webView.loadUrl(url)
        }
    }

    private fun refreshLog() {
        logView.text = PanelService.tail(this, 200).ifBlank { "(kosong)" }
    }

    override fun onBackPressed() {
        if (webView.visibility == View.VISIBLE && webView.canGoBack()) {
            webView.goBack()
            return
        }
        if (webView.visibility == View.VISIBLE) {
            webView.visibility = View.GONE
            controlPanel.visibility = View.VISIBLE
            return
        }
        super.onBackPressed()
    }

    override fun onDestroy() {
        stopTicker()
        executor.shutdownNow()
        super.onDestroy()
    }
}

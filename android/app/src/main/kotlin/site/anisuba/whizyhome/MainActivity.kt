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
    }

    private fun refreshState() {
        val installed = RuntimeInstaller.isInstalled(this)
        installNote.text = if (installed) {
            "Runtime terpasang."
        } else {
            "Runtime belum terpasang. Dibutuhkan sekitar 50 MB unduhan."
        }
        installButton.isEnabled = !installed && !installing
        installButton.text = if (installed) "Runtime siap" else "Pasang runtime"

        startButton.isEnabled = installed
        stopButton.isEnabled = PanelService.running

        if (PanelService.running) {
            val port = currentPort()
            val ip = lanIp()
            statusPill.text = if (ip != null) "$ip:$port" else "port $port"
            showWeb(port)
        } else {
            statusPill.text = "berhenti"
            webView.visibility = View.GONE
            controlPanel.visibility = View.VISIBLE
        }
        refreshLog()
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

        val intent = Intent(this, PanelService::class.java).apply {
            action = PanelService.ACTION_START
            putExtra(PanelService.EXTRA_PORT, port)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent) else startService(intent)

        executor.execute {
            waitForPanel(port)
            runOnUiThread { refreshState() }
        }
    }

    private fun stopPanel() {
        startService(Intent(this, PanelService::class.java).apply { action = PanelService.ACTION_STOP })
        executor.execute {
            Thread.sleep(600)
            runOnUiThread { refreshState() }
        }
    }

    private fun waitForPanel(port: Int) {
        repeat(60) {
            try {
                val connection = java.net.URL("http://127.0.0.1:$port/api/health").openConnection() as java.net.HttpURLConnection
                connection.connectTimeout = 500
                connection.readTimeout = 500
                if (connection.responseCode == 200) {
                    connection.disconnect()
                    return
                }
                connection.disconnect()
            } catch (_: Exception) {
            }
            Thread.sleep(500)
        }
    }

    private fun showWeb(port: Int) {
        controlPanel.visibility = View.GONE
        webView.visibility = View.VISIBLE
        val url = "http://127.0.0.1:$port/"
        if (webView.url != url) webView.loadUrl(url)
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
        executor.shutdownNow()
        super.onDestroy()
    }
}

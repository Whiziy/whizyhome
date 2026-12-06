package site.anisuba.whizyhome

import android.content.Intent
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val channelName = "site.anisuba.whizyhome/panel"

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "start" -> {
                        val port = call.argument<Int>("port") ?: 8090
                        val intent = Intent(this, PanelService::class.java).apply {
                            action = PanelService.ACTION_START
                            putExtra(PanelService.EXTRA_PORT, port)
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(intent)
                        } else {
                            startService(intent)
                        }
                        result.success(true)
                    }

                    "stop" -> {
                        startService(
                            Intent(this, PanelService::class.java).apply {
                                action = PanelService.ACTION_STOP
                            },
                        )
                        result.success(true)
                    }

                    "status" -> result.success(PanelService.running)

                    "logs" -> result.success(PanelService.tail(this, 200))

                    "clearLogs" -> {
                        PanelService.logFile(this).delete()
                        result.success(true)
                    }

                    "setAutostart" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        val port = call.argument<Int>("port") ?: 8090
                        getSharedPreferences(PanelService.PREFS, MODE_PRIVATE)
                            .edit()
                            .putBoolean(PanelService.KEY_AUTOSTART, enabled)
                            .putInt(PanelService.KEY_PORT, port)
                            .apply()
                        result.success(true)
                    }

                    "getAutostart" -> {
                        val prefs = getSharedPreferences(PanelService.PREFS, MODE_PRIVATE)
                        result.success(
                            mapOf(
                                "enabled" to prefs.getBoolean(PanelService.KEY_AUTOSTART, false),
                                "port" to prefs.getInt(PanelService.KEY_PORT, 8090),
                            ),
                        )
                    }

                    else -> result.notImplemented()
                }
            }
    }
}

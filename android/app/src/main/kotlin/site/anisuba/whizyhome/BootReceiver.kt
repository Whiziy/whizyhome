package site.anisuba.whizyhome

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Menyalakan panel otomatis setelah HP reboot, kalau pengguna mengaktifkannya.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return

        val prefs = context.getSharedPreferences(PanelService.PREFS, Context.MODE_PRIVATE)
        if (!prefs.getBoolean(PanelService.KEY_AUTOSTART, false)) return

        val port = prefs.getInt(PanelService.KEY_PORT, 8090)
        val service = Intent(context, PanelService::class.java).apply {
            action = PanelService.ACTION_START
            putExtra(PanelService.EXTRA_PORT, port)
        }
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            context.startForegroundService(service)
        } else {
            context.startService(service)
        }
    }
}

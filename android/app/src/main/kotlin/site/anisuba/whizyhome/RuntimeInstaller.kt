package site.anisuba.whizyhome

import android.content.Context
import android.system.Os
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.json.JSONObject
import org.tukaani.xz.XZInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream

data class RuntimePackage(
    val name: String,
    val version: String,
    val filename: String,
    val sha256: String,
    val size: Long,
)

data class RuntimeLock(
    val arch: String,
    val base: String,
    val totalBytes: Long,
    val packages: List<RuntimePackage>,
)

/**
 * Memasang runtime Termux (node, bash, git, cloudflared) dari paket .deb
 * ke folder privat aplikasi, lalu mengambil kode panel dari GitHub.
 */
object RuntimeInstaller {

    private const val MIRROR = "https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main"
    private const val PANEL_ZIP = "https://codeload.github.com/Whiziy/whizyhome/zip/refs/heads/main"

    fun root(context: Context) = File(context.filesDir, "runtime")
    fun usr(context: Context) = File(root(context), "prefix/usr")
    fun home(context: Context) = File(root(context), "prefix/home")
    fun cache(context: Context) = File(root(context), "cache")
    fun panelDir(context: Context) = File(home(context), "whizyhome")

    fun isInstalled(context: Context): Boolean =
        File(usr(context), "bin/node").exists() &&
            File(panelDir(context), "server.js").exists()

    /** Lengkapi dependensi panel kalau belum ada. Aman dipanggil berulang. */
    fun repair(context: Context) {
        val dir = panelDir(context)
        if (!File(dir, "server.js").exists()) return
        ensureDeps(context, dir)
    }

    fun loadLock(context: Context): RuntimeLock {
        val raw = context.assets.open("runtime.lock.json").bufferedReader().use { it.readText() }
        val json = JSONObject(raw)
        val array = json.getJSONArray("packages")
        val packages = ArrayList<RuntimePackage>(array.length())
        for (index in 0 until array.length()) {
            val item = array.getJSONObject(index)
            packages.add(
                RuntimePackage(
                    name = item.getString("name"),
                    version = item.optString("version"),
                    filename = item.getString("filename"),
                    sha256 = item.getString("sha256"),
                    size = item.optLong("size"),
                )
            )
        }
        return RuntimeLock(
            arch = json.optString("arch", "aarch64"),
            base = json.optString("base"),
            totalBytes = json.optLong("totalBytes"),
            packages = packages,
        )
    }

    fun install(context: Context, progress: (String, Float) -> Unit) {
        val lock = loadLock(context)
        val usr = usr(context)
        val home = home(context)
        val cacheDir = cache(context)
        val tmp = File(root(context), "tmp")
        val logs = File(root(context), "logs")
        cacheDir.mkdirs()
        usr.mkdirs()
        home.mkdirs()
        tmp.mkdirs()
        logs.mkdirs()

        val total = lock.packages.sumOf { it.size }.coerceAtLeast(1)
        var done = 0L

        for (pkg in lock.packages) {
            val baseDone = done
            progress("Mengunduh ${pkg.name}", (baseDone.toFloat() / total) * 0.9f)
            val deb = downloadPackage(
                pkg,
                lock.base.ifBlank { "https://packages.termux.dev/apt/termux-main" },
                cacheDir,
            ) { received ->
                val ratio = ((baseDone + received).toFloat() / total) * 0.9f
                progress("Mengunduh ${pkg.name}", ratio.coerceIn(0f, 0.9f))
            }

            progress("Memasang ${pkg.name}", (baseDone.toFloat() / total) * 0.9f + 0.05f)
            extractDeb(deb, usr)
            done += pkg.size
        }

        progress("Mengambil kode panel", 0.94f)
        fetchPanel(context, cacheDir, panelDir(context))
        progress("Runtime siap", 1f)
    }

    private fun downloadPackage(
        pkg: RuntimePackage,
        base: String,
        cacheDir: File,
        onBytes: (Long) -> Unit,
    ): File {
        val target = File(cacheDir, pkg.filename.substringAfterLast('/'))
        if (target.exists() && target.length() == pkg.size && sha256(target) == pkg.sha256) {
            onBytes(pkg.size)
            return target
        }

        val sources = listOf("$base/${pkg.filename}", "$MIRROR/${pkg.filename}")
        var lastError: Exception? = null

        for (source in sources) {
            try {
                val connection = (URL(source).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 20000
                    readTimeout = 45000
                    instanceFollowRedirects = true
                }
                if (connection.responseCode != 200) {
                    connection.disconnect()
                    throw IllegalStateException("HTTP ${connection.responseCode} dari $source")
                }
                connection.inputStream.use { input ->
                    FileOutputStream(target).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var total = 0L
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            output.write(buffer, 0, read)
                            total += read
                            onBytes(total)
                        }
                    }
                }
                if (sha256(target) != pkg.sha256) {
                    target.delete()
                    throw IllegalStateException("SHA-256 ${pkg.name} tidak cocok")
                }
                return target
            } catch (error: Exception) {
                lastError = error
                target.delete()
            }
        }
        throw IllegalStateException("Gagal mengunduh ${pkg.name}: ${lastError?.message}")
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /** Bongkar `.deb` (format ar) lalu ekstrak `data.tar.xz` ke folder tujuan. */
    private fun extractDeb(deb: File, destination: File) {
        deb.inputStream().buffered().use { stream ->
            val magic = ByteArray(8)
            readFully(stream, magic)
            if (String(magic) != "!<arch>\n") throw IllegalStateException("bukan paket .deb")

            while (true) {
                val header = ByteArray(60)
                if (!readFully(stream, header)) break
                val name = String(header, 0, 16).trim().trimEnd('/')
                val size = String(header, 48, 10).trim().toLongOrNull() ?: 0L
                if (name.startsWith("data.tar")) {
                    extractTar(stream, size, destination)
                    return
                }
                skipFully(stream, size + (size % 2))
            }
        }
    }

    private fun extractTar(stream: InputStream, size: Long, destination: File) {
        val bounded = BoundedInputStream(stream, size)
        val xz = XZInputStream(bounded)
        val links = ArrayList<Pair<File, String>>()

        TarArchiveInputStream(xz).use { tar ->
            while (true) {
                val entry = tar.nextEntry ?: break
                val relative = relativePath(entry.name) ?: continue
                if (relative.isEmpty()) continue
                val target = File(destination, relative)

                when {
                    entry.isSymbolicLink -> {
                        target.parentFile?.mkdirs()
                        links.add(target to entry.linkName)
                    }
                    entry.isDirectory -> target.mkdirs()
                    else -> {
                        target.parentFile?.mkdirs()
                        FileOutputStream(target).use { output -> tar.copyTo(output) }
                        val mode = entry.mode and 0x1FF
                        target.setReadable(true, true)
                        target.setWritable(true, true)
                        if (mode and 0x49 != 0) target.setExecutable(true, false)
                    }
                }
            }
        }

        for ((link, name) in links) {
            link.delete()
            try {
                Os.symlink(name, link.absolutePath)
            } catch (_: Throwable) {
                val resolved = resolveLink(link.parentFile, name)
                if (resolved != null && resolved.exists() && resolved.isFile) {
                    resolved.copyTo(link, overwrite = true)
                    link.setExecutable(resolved.canExecute(), false)
                }
            }
        }
    }

    private fun resolveLink(from: File?, name: String): File? {
        val target = File(name)
        if (target.isAbsolute) return target
        return File(from, name).canonicalFile
    }

    /** `data/data/com.termux/files/usr/x` -> `x`. */
    private fun relativePath(name: String): String? {
        var path = name.removePrefix("./")
        val marker = "data/data/com.termux/files/usr/"
        val index = path.indexOf(marker)
        if (index >= 0) return path.substring(index + marker.length)
        if (path.startsWith("usr/")) return path.substring(4)
        return path
    }

    private fun fetchPanel(context: Context, cacheDir: File, target: File) {
        if (File(target, "server.js").exists()) {
            ensureDeps(context, target)
            return
        }
        val zip = File(cacheDir, "panel.zip")
        downloadTo(PANEL_ZIP, zip)
        target.mkdirs()

        ZipInputStream(zip.inputStream().buffered()).use { input ->
            while (true) {
                val entry = input.nextEntry ?: break
                val name = entry.name.removePrefix("whizyhome-main/")
                if (name.isEmpty() || entry.isDirectory) continue
                val file = File(target, name)
                file.parentFile?.mkdirs()
                FileOutputStream(file).use { output -> input.copyTo(output) }
            }
        }
        ensureDeps(context, target)
    }

    /**
     * Kode panel di GitHub tidak membawa node_modules. Dependensi runtime
     * (fastify, ws) dibundel di APK sebagai assets/deps.zip.
     *
     * Dipanggil juga oleh PanelService sebelum menyalakan panel, jadi
     * instalasi lama yang belum punya node_modules ikut sembuh sendiri.
     */
    fun ensureDeps(context: Context, target: File) {
        val marker = File(target, "node_modules/fastify/package.json")
        if (marker.exists()) return
        target.mkdirs()
        context.assets.open("deps.zip").use { raw ->
            ZipInputStream(raw.buffered()).use { input ->
                while (true) {
                    val entry = input.nextEntry ?: break
                    if (entry.isDirectory) continue
                    // Zip lama buatan Windows bisa memakai backslash.
                    val name = entry.name.replace('\\', '/')
                    if (name.isEmpty()) continue
                    val file = File(target, name)
                    file.parentFile?.mkdirs()
                    FileOutputStream(file).use { output -> input.copyTo(output) }
                }
            }
        }
    }

    private fun downloadTo(url: String, target: File) {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 20000
            readTimeout = 45000
            instanceFollowRedirects = true
        }
        if (connection.responseCode != 200) {
            connection.disconnect()
            throw IllegalStateException("HTTP ${connection.responseCode} dari $url")
        }
        connection.inputStream.use { input ->
            FileOutputStream(target).use { output -> input.copyTo(output) }
        }
    }

    private fun readFully(stream: InputStream, buffer: ByteArray): Boolean {
        var offset = 0
        while (offset < buffer.size) {
            val read = stream.read(buffer, offset, buffer.size - offset)
            if (read < 0) return if (offset == 0) false else throw IllegalStateException("berkas terpotong")
            offset += read
        }
        return true
    }

    private fun skipFully(stream: InputStream, count: Long) {
        var left = count
        val buffer = ByteArray(8 * 1024)
        while (left > 0) {
            val read = stream.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
            if (read < 0) return
            left -= read
        }
    }

    private class BoundedInputStream(private val inner: InputStream, private var left: Long) : InputStream() {
        override fun read(): Int {
            if (left <= 0) return -1
            val value = inner.read()
            if (value >= 0) left--
            return value
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (left <= 0) return -1
            val read = inner.read(buffer, offset, minOf(left, length.toLong()).toInt())
            if (read > 0) left -= read
            return read
        }
    }
}

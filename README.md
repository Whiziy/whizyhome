<div align="center">

  <img src="screenshot/1.jpg" alt="Dashboard WhizyHome" width="100%" style="max-width: 860px; border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,0.35);">

  <br/><br/>

  <h1>WhizyHome</h1>
  <p><strong>Panel Home Server Android tanpa Root: SSH, Tunnel, Aplikasi, File Manager &amp; Terminal</strong></p>

  <p>
    <img src="https://img.shields.io/badge/versi-v0.2.0-blue?style=flat-square" alt="Versi">
    <img src="https://img.shields.io/badge/Termux-Android%207.0%2B-06B6D4?style=flat-square" alt="Termux">
    <img src="https://img.shields.io/badge/Node.js-%3E%3D22.5-339933?style=flat-square" alt="Node.js">
    <img src="https://img.shields.io/badge/build-tanpa%20build%20step-8B5CF6?style=flat-square" alt="Tanpa build step">
    <a href="LICENSE"><img src="https://img.shields.io/badge/lisensi-MIT-EAB308?style=flat-square" alt="Lisensi"></a>
  </p>

  <p>
    <a href="#pasang-di-termux"><img src="https://img.shields.io/badge/Panduan-Pasang%20di%20Termux-10B981?style=for-the-badge&logo=gnubash&logoColor=white" alt="Panduan Pasang"></a>
    <a href="https://f-droid.org/packages/com.termux.api/"><img src="https://img.shields.io/badge/Termux%3AAPI-F--Droid-0284C7?style=for-the-badge&logo=android&logoColor=white" alt="Termux:API"></a>
    <a href="https://github.com/Whiziy/whizyhome"><img src="https://img.shields.io/badge/Repositori-GitHub-18181B?style=for-the-badge&logo=github&logoColor=white" alt="GitHub"></a>
  </p>

</div>

---

## Apa Ini

WhizyHome menjalankan satu panel web dari HP Android lewat Termux, tanpa root dan tanpa Docker. Panel ini mengatur SSH, tunnel publik, aplikasi tambahan, proses, file, dan terminal dari browser. Semua ditulis dengan Node.js biasa: tidak ada build step, tidak ada framework frontend, dan hanya dua dependency (`fastify` dan `ws`).

| Bagian | Isi |
| :--- | :--- |
| Ringkasan | CPU, memori, penyimpanan, uptime, baterai, dan alamat IP |
| Aplikasi | Pasang, jalankan, hentikan, dan hapus aplikasi dari manifest |
| SSH | Nyalakan server SSH, lihat perintah dan public key |
| Tunnel | Quick tunnel atau named tunnel lewat `cloudflared` |
| Proses | Daftar proses dan port yang sedang mendengarkan |
| File | Jelajah folder, buka file, unggah, ubah nama, dan hapus |
| Terminal | Shell interaktif lewat WebSocket |
| Operasional | Versi, tarik update dari git, backup database, dan audit |

---

## Pasang di Termux

Satu perintah, dari Termux resmi ([F-Droid](https://f-droid.org/packages/com.termux/)):

```bash
pkg update -y && pkg install -y git && rm -rf ~/whizyhome && git clone https://github.com/Whiziy/whizyhome.git ~/whizyhome && cd ~/whizyhome && bash scripts/install.sh
```

Installer memasang Node.js, memperbaiki library kalau versinya tidak cocok, memasang dependency npm, menyiapkan autostart, lalu menyalakan panel. Prosesnya aman diulang: kalau Node sudah sehat, tahap paket dilewati dan installer langsung ke npm.

> Panel sudah pernah dipasang dan ingin versi terbaru? Jalankan `cd ~/whizyhome && bash scripts/whizy.sh update`. Perintah itu menarik kode dari GitHub, menyimpan perubahan lokal sebagai patch di `~/.whizyhome/backups/`, lalu menyalakan ulang panel.

---

## Termux:API untuk Baterai

Android menutup `/sys/class/power_supply` untuk aplikasi biasa, jadi persentase baterai hanya terbaca lewat Termux:API. Tanpa aplikasi ini, kartu baterai menampilkan "tidak tersedia" beserta alasannya.

1. Pasang aplikasi pendamping [**Termux:API**](https://f-droid.org/packages/com.termux.api/) dari F-Droid. Pakai sumber yang sama dengan Termux, jangan campur dengan Play Store, supaya tanda tangan aplikasinya cocok.
2. Pasang paket pendukungnya di Termux dan cek sekali:

   ```bash
   pkg install -y termux-api && termux-battery-status
   ```

3. Kalau Android meminta izin, pilih **Izinkan**. Setelah itu persentase baterai dan status pengisian muncul di kartu Baterai.

Installer sudah memasang paket `termux-api` otomatis. Aplikasinya tetap harus dipasang manual dari F-Droid.

---

## Akses Dashboard & Login Default

- **Di HP sendiri**: `http://127.0.0.1:8080`
- **Satu jaringan WiFi**: `http://<IP-Lokal-HP>:8080`
- **Dari internet**: URL Cloudflare Tunnel di tab Tunnel
- **Login bawaan**: `admin` / `admin123`, segera ganti dari menu **Ganti password**

Panel mendengarkan di `0.0.0.0`, jadi bisa dibuka dari perangkat lain di WiFi yang sama. Installer dan `scripts/whizy.sh` mencetak semua alamat privat (192.168.x, 10.x, 172.16 sampai 172.31). Alamat operator seluler tidak dicetak karena tidak bisa dijangkau dari perangkat lain.

> Halaman menolak koneksi? Cek dua hal: port ikut ditulis di URL, dan panel benar-benar hidup. `bash scripts/whizy.sh status` menjawab yang kedua. Kalau port dipakai proses lain, `start` mencetak 6 baris terakhir log dan menyebut port yang bentrok.

## IP Tetap walau WiFi Putus

Router memberi IP lewat DHCP, dan nomornya bisa berganti setiap HP menyambung ulang. Panel tidak bisa mengunci IP dari dalam aplikasi, jadi kuncinya ada di jaringan. Pilih satu cara:

1. **DHCP reservation di router.** Buka halaman admin router, cari menu DHCP atau *Static Lease*, lalu ikat MAC address HP ke satu IP, misalnya `192.168.1.50`. Setelan ini bertahan setelah HP reboot dan tidak perlu diulang di HP.
2. **Matikan MAC acak dulu.** Android bisa memakai MAC acak per jaringan. Buka *Pengaturan ➜ WiFi ➜ jaringan rumah ➜ Privasi* dan pilih **Use device MAC**. Tanpa langkah ini, IP yang diikat router tidak cocok dengan MAC yang dipakai HP.
3. **IP statis di HP.** Kalau router tidak punya DHCP reservation, buka *Pengaturan ➜ WiFi ➜ jaringan rumah ➜ Ubah jaringan ➜ IP settings: Static*, lalu isi IP di luar rentang DHCP, gateway, dan DNS. Contoh: IP `192.168.1.50`, gateway `192.168.1.1`, DNS `1.1.1.1`.

Setelah IP terkunci, alamat panel tidak berubah lagi: `http://192.168.1.50:8080`. Kalau IP terlanjur berganti, `bash scripts/whizy.sh status` mencetak alamat yang sedang dipakai.

---

## Fitur Utama

- **Pemantauan Real-Time**: CPU, memori, penyimpanan, uptime, baterai, dan alamat IP diperbarui tiap 5 detik.
- **Terminal di Browser**: Shell interaktif lewat WebSocket, tersambung begitu tab dibuka dan menyambung ulang sendiri kalau terputus.
- **File Manager**: Jelajah folder, buka file teks, unggah, buat folder, ubah nama, dan hapus.
- **App Center**: Pasang aplikasi dari manifest, tombol Jalankan menunggu port benar-benar terbuka sebelum melaporkan berhasil.
- **Tunnel Bawaan**: Quick tunnel `cloudflared` dengan satu klik, atau named tunnel untuk domain sendiri.
- **Backup & Audit**: Buat backup database, lihat riwayat aksi yang mengubah state.
- **Update 1-Klik**: Tab Operasional bisa menarik kode terbaru dari git dan menyalakan ulang panel.

---

## Aplikasi Bawaan

Setiap aplikasi di `apps/*.json` punya perintah `install` dan `start`, port, dan opsional `installCheck` untuk menandai apakah paketnya benar-benar terpasang. Tombol **Pasang** menjalankan `install`; tombol **Jalankan** memasang dulu kalau perlu, lalu menunggu port-nya menerima koneksi. Tombol **Uninstall** menghapus folder kerja aplikasi, dan hanya folder di dalam `~/.whizyhome` yang boleh dihapus.

| Aplikasi | Port | Keterangan |
| :--- | :--- | :--- |
| **9Router** | `20128` | Gateway multi-model AI untuk OpenCode dan editor lain, password awal `123456` |
| **Nextcloud** | `8088` | PHP built-in server, isi file di `~/.whizyhome/apps/nextcloud` |
| **Immich** | `2283` | Ditandai tidak didukung di Termux, tombol pasang nonaktif |

Menambah aplikasi baru cukup menaruh file JSON di folder `apps/`, tidak perlu mengubah kode panel.

---

## Perintah Harian

| Kebutuhan | Perintah |
| :--- | :--- |
| Nyalakan panel | `bash scripts/whizy.sh start` |
| Hentikan panel | `bash scripts/whizy.sh stop` |
| Nyalakan ulang | `bash scripts/whizy.sh restart` |
| Cek status dan port | `bash scripts/whizy.sh status` |
| Lihat log panel | `bash scripts/whizy.sh logs` |
| Tarik update dari GitHub | `bash scripts/whizy.sh update` |

Port bisa dipilih saat start atau restart. Tanpa argumen, panel memakai port terakhir yang berhasil jalan, lalu `8080`:

```bash
bash scripts/whizy.sh start 3000
bash scripts/whizy.sh restart --port 3000
WHIZY_PORT=3000 bash scripts/whizy.sh restart
```

Port terakhir disimpan di `~/.whizyhome/panel.port`, jadi autostart setelah reboot tetap memakai port yang sama. Nilai di luar 1 sampai 65535 ditolak.

---

## Agar Panel Tetap Aktif 24 Jam

1. Pasang add-on [**Termux:Boot**](https://f-droid.org/packages/com.termux.boot/) dari F-Droid. Installer menyalin `scripts/termux-boot.sh` ke `~/.termux/boot/whizyhome.sh`, jadi panel menyala sendiri setelah HP reboot.
2. Buka *Pengaturan HP ➜ Aplikasi ➜ Termux ➜ Baterai*, pilih **Tidak Dibatasi**.
3. Kunci Termux di menu *Recent Apps* agar tidak ditutup sistem.
4. Pada Android 12 ke atas, kalau proses sering berhenti dengan `signal 9`, aktifkan *Disable child process restrictions* di *Opsi Pengembang*.

---

## Data & Folder Kerja

Semua data ada di `~/.whizyhome`, bisa dipindah lewat `WHIZY_HOME`:

```
~/.whizyhome/
  config.json     port, host, mode tunnel, hostname
  panel.db        SQLite: user, sesi, aplikasi, audit
  panel.port      port terakhir yang berhasil jalan
  apps/           folder kerja tiap aplikasi
  logs/           log panel, aplikasi, dan cloudflared
  backups/        backup panel.db, config, dan patch git
  bin/            cloudflared hasil unduhan installer
```

---

## Keamanan

Panel berjalan sebagai user Termux, jadi siapa pun yang bisa login ke panel punya akses penuh ke server. Panel mendengarkan di semua antarmuka supaya bisa dibuka dari HP lain di WiFi yang sama, jadi jangan pasang di jaringan yang tidak dipercaya tanpa tunnel.

Password di-hash dengan scrypt, sesi berupa cookie HttpOnly, setiap request yang mengubah state wajib membawa header CSRF, dan login dibatasi 5 percobaan gagal per 15 menit per IP. Satu panel hanya punya satu akun admin.

---

## Tes & Catatan Rilis

```bash
npm test
```

Suite memakai `node --test` dan tidak butuh jaringan. Untuk domain tunnel sendiri, ikuti [docs/named-tunnel.md](docs/named-tunnel.md).

- Lisensi **MIT**, lihat [LICENSE](LICENSE).
- Repositori: [github.com/Whiziy/whizyhome](https://github.com/Whiziy/whizyhome).

# WhizyHome

Panel home server untuk Android tanpa root. SSH, tunnel publik, aplikasi, monitor proses, file manager, dan terminal dalam satu halaman web yang dibuka dari browser.

![Dashboard WhizyHome](screenshot/1.jpg)

Semua berjalan di Termux dengan Node.js. Tidak ada build step, tidak ada Docker, dan tidak perlu root.

## Isi panel

| Tab | Fungsi |
| --- | --- |
| Ringkasan | CPU, memori, penyimpanan, uptime, baterai, alamat IP |
| Aplikasi | Pasang, jalankan, hentikan, dan hapus aplikasi dari manifest |
| SSH | Status server SSH dan port-nya |
| Tunnel | Quick tunnel atau named tunnel lewat cloudflared |
| Proses | Daftar proses dan port yang sedang mendengarkan |
| File | Jelajah folder, buka file, unggah, ubah nama, dan hapus |
| Terminal | Shell interaktif lewat WebSocket |
| Operasional | Versi, tarik update dari git, backup database, dan audit |

## Pasang

Satu cara pasang: Termux, lewat `scripts/install.sh`.

```bash
pkg install -y git
git clone https://github.com/Whiziy/whizyhome.git ~/whizyhome
cd ~/whizyhome
bash scripts/install.sh
```

Installer memasang Node.js, memperbaiki library kalau versinya tidak cocok, memasang dependency npm, menyiapkan autostart, lalu menyalakan panel. Prosesnya aman diulang: kalau Node sudah sehat, tahap paket dilewati.

Login awal `admin` / `admin123`. Ganti password dari menu **Ganti password** di dashboard.

## Buka dari HP lain

Panel mendengarkan di `0.0.0.0`, jadi bisa dibuka dari perangkat lain di WiFi yang sama. Alamatnya `http://<ip-hp>:<port>`, contoh `http://192.168.1.5:8080`. Installer dan `scripts/whizy.sh` mencetak semua alamat privat (192.168.x, 10.x, 172.16 sampai 172.31). Alamat operator seluler tidak dicetak karena tidak bisa dijangkau dari perangkat lain.

Kalau halaman menolak koneksi, cek dua hal: port ikut ditulis di URL, dan panel benar-benar hidup. `bash scripts/whizy.sh status` menjawab yang kedua. Kalau port dipakai proses lain, `start` mencetak 6 baris terakhir log dan menyebut port yang bentrok.

## Baterai butuh Termux:API

Android menutup `/sys/class/power_supply` untuk aplikasi biasa, jadi persentase baterai hanya terbaca lewat Termux:API. Pasang aplikasinya dari F-Droid:

[https://f-droid.org/packages/com.termux.api/](https://f-droid.org/packages/com.termux.api/)

Installer sudah memasang paket `termux-api` di dalam Termux. Aplikasinya tetap harus dipasang manual dari F-Droid, lalu dibuka sekali supaya service-nya aktif. Tanpa aplikasi itu, kartu baterai menampilkan "tidak tersedia" beserta alasannya.

## Perintah harian

```bash
bash scripts/whizy.sh start
bash scripts/whizy.sh stop
bash scripts/whizy.sh restart
bash scripts/whizy.sh status
bash scripts/whizy.sh logs
bash scripts/whizy.sh update
```

Port bisa dipilih saat start atau restart. Tanpa argumen, panel memakai port terakhir yang berhasil jalan, lalu `8080`:

```bash
bash scripts/whizy.sh start 3000
bash scripts/whizy.sh restart --port 3000
WHIZY_PORT=3000 bash scripts/whizy.sh restart
```

Port terakhir disimpan di `~/.whizyhome/panel.port`, jadi autostart setelah reboot tetap memakai port yang sama. Nilai di luar 1 sampai 65535 ditolak.

`update` menarik kode terbaru dari GitHub, lalu menyalakan ulang panel:

```bash
bash scripts/whizy.sh update 3000
```

Kalau ada perubahan lokal pada file yang dilacak git, `update` menyimpannya dulu sebagai patch di `~/.whizyhome/backups/` sebelum reset.

## Aplikasi

Setiap aplikasi di `apps/*.json` punya perintah `install` dan `start`, port, dan opsional `installCheck` untuk menandai apakah paketnya benar-benar terpasang. Tombol **Pasang** menjalankan `install`; tombol **Jalankan** memasang dulu kalau perlu, lalu menunggu port-nya benar-benar menerima koneksi sebelum melaporkan berhasil. Tombol **Uninstall** menghapus folder kerja aplikasi, dan hanya folder di dalam `~/.whizyhome` yang boleh dihapus.

Manifest yang ada sekarang:

| Aplikasi | Port | Catatan |
| --- | --- | --- |
| 9Router | 20128 | Gateway multi-model AI, password awal `123456` |
| Nextcloud | 8088 | PHP built-in server, isi file di `~/.whizyhome/apps/nextcloud` |
| Immich | 2283 | Ditandai tidak didukung di Termux, tombol pasang nonaktif |

## Tunnel publik

Default memakai quick tunnel `cloudflared` dengan URL acak yang berganti setiap restart. Untuk domain sendiri, ikuti [docs/named-tunnel.md](docs/named-tunnel.md). Panel mencari `cloudflared` di `~/.whizyhome/bin` dulu, baru di PATH, jadi tunnel tetap jalan walau PATH dirapikan.

## Autostart

Autostart setelah HP reboot butuh add-on **Termux:Boot** dari F-Droid. Installer menyalin `scripts/termux-boot.sh` ke `~/.termux/boot/whizyhome.sh`. Jangan lupa mematikan optimasi baterai untuk Termux, kalau tidak Android mematikan prosesnya saat layar mati.

## Data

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

## Keamanan

Panel berjalan sebagai user Termux, jadi siapa pun yang bisa login ke panel punya akses penuh ke server. Panel mendengarkan di semua antarmuka supaya bisa dibuka dari HP lain di WiFi yang sama, jadi jangan pasang di jaringan yang tidak dipercaya tanpa tunnel.

Password di-hash dengan scrypt, sesi berupa cookie HttpOnly, setiap request yang mengubah state wajib membawa header CSRF, dan login dibatasi 5 percobaan gagal per 15 menit per IP. Satu panel hanya punya satu akun admin.

## Tes

```bash
npm test
```

Suite memakai `node --test` dan tidak butuh jaringan.

## Lisensi

MIT.

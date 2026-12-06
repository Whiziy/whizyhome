# WhizyHome

Panel home server untuk Android tanpa root. Jalankan SSH, tunnel publik, aplikasi, monitor proses, file manager, dan terminal dari satu halaman web.

Satu cara pasang: Termux, lewat `scripts/install.sh`. Autostart memakai add-on Termux:Boot.

## Pasang lewat Termux

```bash
pkg install -y git
git clone https://github.com/Whiziy/whizyhome.git ~/whizyhome
cd ~/whizyhome
bash scripts/install.sh
```

Panel berjalan di `http://127.0.0.1:8080`, dan juga bisa dibuka dari HP lain di WiFi yang sama lewat alamat IP HP: `http://<ip-hp>:8080`. Installer mencetak semua alamat jaringan lokalnya di akhir. Hanya alamat privat (192.168.x, 10.x, 172.16-31.x) yang dicetak, karena IP operator seluler tidak bisa dibuka dari perangkat lain.

Kalau panel gagal menyala, `scripts/whizy.sh start` mencetak 6 baris terakhir log dan menyebut kalau port-nya sedang dipakai proses lain.

Login awal `admin` / `admin123`, ganti segera dari menu **Ganti password** di dashboard.

Untuk membaca baterai di HP, pasang aplikasi **Termux:API** dari F-Droid. Installer memasang paket `termux-api`; tanpa aplikasinya status baterai tampil "tidak tersedia".

Perintah harian:

```bash
bash scripts/whizy.sh start|stop|restart|update|status|logs
```

Port bisa dipilih saat start atau restart. Tanpa argumen, panel memakai port terakhir yang berhasil jalan, lalu `8080`:

```bash
bash scripts/whizy.sh start 3000
bash scripts/whizy.sh restart --port 3000
WHIZY_PORT=3000 bash scripts/whizy.sh restart
```

`update` menarik kode terbaru dari GitHub lalu menyalakan ulang panel:

```bash
bash scripts/whizy.sh update 3000
```

Kalau ada perubahan lokal pada file yang dilacak git, `update` menyimpannya sebagai patch di `~/.whizyhome/backups/` sebelum reset, jadi tidak ada yang hilang tanpa jejak.

Autostart setelah HP reboot butuh add-on **Termux:Boot** dari F-Droid. Installer menyalin `scripts/termux-boot.sh` ke `~/.termux/boot/whizyhome.sh`.

## Tunnel publik

Default memakai quick tunnel `cloudflared` dengan URL acak yang berganti setiap restart. Untuk domain sendiri, ikuti [docs/named-tunnel.md](docs/named-tunnel.md).

## Data

Semua data ada di `~/.whizyhome` (bisa diubah lewat `WHIZY_HOME`):

```
~/.whizyhome/
  config.json     port, mode tunnel, hostname
  panel.db        SQLite: user, sesi, app, audit
  logs/           log panel dan cloudflared
  backups/        backup panel.db dan config
```

## Keamanan

Panel berjalan sebagai user Termux, jadi siapa pun yang bisa login ke panel punya akses penuh ke server. Panel mendengarkan di semua antarmuka (`0.0.0.0`) supaya bisa dibuka dari HP lain di WiFi yang sama, jadi jangan pasang di jaringan yang tidak dipercaya tanpa tunnel. Password di-hash scrypt, sesi berupa cookie HttpOnly, semua request yang mengubah state wajib header CSRF, dan login dibatasi 5 percobaan gagal per 15 menit per IP.

## Lisensi

MIT.

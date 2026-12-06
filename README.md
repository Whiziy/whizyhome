# WhizyHome

Panel home server untuk Android tanpa root. Jalankan SSH, tunnel publik, aplikasi, monitor proses, file manager, dan terminal dari satu halaman web.

Dua cara pasang:

- **Termux** — skrip installer di `scripts/install.sh`, autostart lewat add-on Termux:Boot.
- **APK Flutter** — aplikasi `WhizyHome` yang mengunduh runtime sendiri saat setup pertama (lihat `app/`).

## Pasang lewat Termux

```bash
pkg install -y git
git clone https://github.com/Whiziy/whizyhome.git ~/whizyhome
cd ~/whizyhome
bash scripts/install.sh
```

Panel berjalan di `http://127.0.0.1:8090`. Login awal `admin` / `admin123`, ganti segera dari menu **Ganti password** di dashboard.

Perintah harian:

```bash
bash scripts/whizy.sh start|stop|restart|status|logs
```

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

Panel berjalan sebagai user Termux, jadi siapa pun yang bisa login ke panel punya akses penuh ke server. Bind default `127.0.0.1`, akses lewat tunnel. Password di-hash scrypt, sesi berupa cookie HttpOnly, semua request yang mengubah state wajib header CSRF, dan login dibatasi 5 percobaan gagal per 15 menit per IP.

## Lisensi

MIT.

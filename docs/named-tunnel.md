# Memakai domain sendiri (named tunnel)

Secara default WhizyHome memakai quick tunnel: URL `*.trycloudflare.com` yang berubah setiap panel dijalankan ulang. Panduan ini menggantinya dengan named tunnel Cloudflare, sehingga panel punya satu alamat tetap seperti `whizyhome.domainanda.com`.

Yang dibutuhkan:

- Domain aktif di akun Cloudflare, nameserver sudah mengarah ke Cloudflare.
- `cloudflared` terpasang (`pkg install cloudflared` di Termux).
- Akses browser sekali untuk otorisasi.

## 1. Login cloudflared

```bash
cloudflared tunnel login
```

Perintah ini menampilkan URL. Buka di browser, pilih zona domain Anda, klik Authorize. Setelah berhasil, `~/.cloudflared/cert.pem` terbentuk.

## 2. Buat tunnel

```bash
cloudflared tunnel create whizyhome
```

Catat dua hal dari outputnya: nama tunnel dan path file kredensial JSON (`~/.cloudflared/<UUID>.json`).

## 3. Tulis config

Buat `~/.cloudflared/config.yml`:

```yaml
tunnel: whizyhome
credentials-file: /data/data/com.termux/files/home/.cloudflared/<UUID>.json

ingress:
  - hostname: whizyhome.domainanda.com
    service: http://127.0.0.1:8080
  - service: http_status:404
```

Baris terakhir wajib ada. Tanpa catch-all, cloudflared menolak config.

Angka di `service:` harus sama dengan port panel saat ini. Kalau panel jalan di 3000, tulis `http://127.0.0.1:3000`. Panel menyamakan baris ini sendiri setiap kali named tunnel dinyalakan, jadi salah port tidak lagi berakhir 502.

Catatan sertifikat: Universal SSL Cloudflare hanya mencakup satu level subdomain. `panel.domainanda.com` dapat sertifikat, `panel.whizy.domainanda.com` tidak, kecuali memakai Total TLS (berbayar). Pakai satu level saja.

## 4. Arahkan DNS

```bash
cloudflared tunnel route dns whizyhome whizyhome.domainanda.com
```

Perintah ini membuat CNAME ke tunnel. Tidak perlu menambah record manual di dashboard.

## 5. Uji dulu secara manual

```bash
cloudflared tunnel run whizyhome
```

Buka `https://whizyhome.domainanda.com`. Kalau panel tampil, hentikan dengan Ctrl+C dan lanjut ke langkah berikutnya.

## 6. Ubah config panel

Edit `~/.whizyhome/config.json`:

```json
{
  "tunnel": {
    "mode": "named",
    "hostname": "whizyhome.domainanda.com",
    "credentialsFile": "/data/data/com.termux/files/home/.cloudflared/config.yml"
  }
}
```

`credentialsFile` di sini adalah path file **config.yml**, bukan JSON kredensial. Panel menjalankan `cloudflared tunnel --config <file> run <hostname>`.

Lalu restart panel:

```bash
whizy.sh restart
```

Tombol Reconnect di tab Tunnel sekarang menyalakan named tunnel, dan URL yang ditampilkan adalah domain Anda.

## 7. Autostart setelah reboot

Kalau memakai Termux:Boot, panel yang menyalakan tunnel saat boot, jadi tidak perlu service tambahan. Pastikan `~/.termux/boot/whizyhome.sh` ada dan bisa dieksekusi:

```bash
chmod +x ~/.termux/boot/whizyhome.sh
```

Kalau ingin cloudflared sebagai service terpisah dari panel:

```bash
pkg install termux-services
sv-enable cloudflared
```

## 8. Rollback ke quick tunnel

Kembalikan `mode` menjadi `quick` di `config.json`, kosongkan `hostname`, lalu `whizy.sh restart`. URL trycloudflare baru akan muncul di tab Tunnel.

## Kalau gagal

- `TLS handshake failure` di browser: subdomain terlalu dalam, atau sertifikat belum terbit. Tunggu beberapa menit, lalu cek tab SSL/TLS di dashboard Cloudflare.
- `failed to connect to origin`: panel tidak jalan di port yang dituju. Cek `curl http://127.0.0.1:8080/api/health` dengan angka port panel Anda.
- `Unauthorized: tunnel not found`: nama tunnel di config berbeda dengan hasil `cloudflared tunnel list`.
- Tunnel hidup tapi 502: cloudflared jalan, originnya tidak. Biasanya port di `service:` berbeda dengan port panel. Panel memperbaikinya sendiri saat named tunnel dinyalakan, jadi cukup jalankan ulang panel. Cek juga `~/.whizyhome/logs/cloudflared.log` dan `~/.whizyhome/logs/panel.log`.

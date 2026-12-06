#!/data/data/com.termux/files/usr/bin/bash
# Pemasangan WhizyHome di Termux.
set -u

export PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
export PATH="$PREFIX/bin:$PATH"
export LD_LIBRARY_PATH="$PREFIX/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export DEBIAN_FRONTEND=noninteractive

APP_DIR="${WHIZY_APP_DIR:-$HOME/whizyhome}"
HOME_DIR="${WHIZY_HOME:-$HOME/.whizyhome}"
PORT="${WHIZY_PORT:-8080}"

echo "== WhizyHome installer =="

if [ ! -d "$APP_DIR" ]; then
  echo "Folder aplikasi $APP_DIR tidak ada. Clone repo lebih dulu:" >&2
  echo "  git clone https://github.com/Whiziy/whizyhome.git $APP_DIR" >&2
  exit 1
fi

# Satu-satunya cara tahu node sehat: benar-benar menjalankannya. `command -v node`
# tetap sukses walau binernya gagal link ke libc++.
node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  node -e 'process.exit(0)' >/dev/null 2>&1
}

# Soname yang tidak ketemu, misal "libicui18n.so.79". Kosong kalau node tidak ada.
missing_libs() {
  command -v node >/dev/null 2>&1 || return 0
  ldd "$PREFIX/bin/node" 2>/dev/null | awk '/not found/{print $1}' | sort -u
}

# Dependency dianggap siap kalau fastify terpasang dan tidak lebih tua dari
# package.json. Menghindari npm install berulang di setiap run.
deps_ok() {
  [ -f "$APP_DIR/node_modules/fastify/package.json" ] || return 1
  [ "$APP_DIR/package.json" -nt "$APP_DIR/node_modules/fastify/package.json" ] && return 1
  return 0
}

# Repo tambahan pihak ketiga sering mati (404) dan membuat apt-get update
# berhenti dengan error, sehingga upgrade sesudahnya tidak pernah jalan.
# Repo resmi tetap dipakai; hanya file tambahan yang dipindahkan sementara.
apt_stash=""
disable_extra_sources() {
  local dir="$PREFIX/etc/apt/sources.list.d"
  [ -d "$dir" ] || return 0
  apt_stash="$HOME/.whizyhome-apt-disabled"
  mkdir -p "$apt_stash" || return 0
  local file moved=0
  for file in "$dir"/*.list; do
    [ -e "$file" ] || continue
    if mv -f "$file" "$apt_stash/" 2>/dev/null; then
      echo "   mematikan repo tambahan: $(basename "$file")"
      moved=1
    fi
  done
  [ "$moved" = 1 ] || rmdir "$apt_stash" 2>/dev/null || true
}

restore_extra_sources() {
  [ -n "$apt_stash" ] || return 0
  [ -d "$apt_stash" ] || return 0
  mv -f "$apt_stash"/*.list "$PREFIX/etc/apt/sources.list.d/" 2>/dev/null || true
  rmdir "$apt_stash" 2>/dev/null || true
  apt_stash=""
}

# Kembalikan repo yang sempat dimatikan run sebelumnya yang terhenti di tengah.
if [ -d "$HOME/.whizyhome-apt-disabled" ]; then
  apt_stash="$HOME/.whizyhome-apt-disabled"
  restore_extra_sources
fi

APT_OPTS="-o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20 -o Acquire::Retries=1"
APT_LOG="$PREFIX/tmp/whizy-apt.log"

# Mirror yang menggantung membuat apt menunggu tanpa batas. Beri batas waktu
# dan tampilkan baris terakhir supaya installer tidak diam berjam-jam.
apt_run() {
  mkdir -p "$PREFIX/tmp" 2>/dev/null || true
  timeout 240 apt-get $APT_OPTS "$@" >"$APT_LOG" 2>&1
  local code=$?
  if [ "$code" -ne 0 ]; then
    tail -n 3 "$APT_LOG" 2>/dev/null | sed 's/^/   /'
  fi
  return "$code"
}

# Repo mati hampir selalu di sources.list.d. Coba update biasa sekali; kalau
# gagal, sisihkan repo tambahan lalu ulang tanpa menyentuh sources.list resmi.
apt_update() {
  apt_run update && return 0
  disable_extra_sources
  apt_run update || true
}

# Mirror pihak ketiga sering tertinggal beberapa versi dari paket node-nya,
# sehingga node minta libicu.so.79 sementara mirror masih punya versi lama.
# Coba repo resmi, tapi kembalikan mirror lama kalau tidak terjangkau.
repair_sources() {
  local list="$PREFIX/etc/apt/sources.list"
  [ -f "$list" ] || return 0
  grep -q 'packages\.termux\.dev/apt/termux-main' "$list" && return 0
  echo "   mencoba mirror resmi packages.termux.dev"
  cp -f "$list" "$list.bak" 2>/dev/null || true
  printf '%s\n' 'deb https://packages.termux.dev/apt/termux-main stable main' >"$list"
  if apt_update; then
    echo "   mirror resmi siap"
    return 0
  fi
  echo "   mirror resmi tidak terjangkau, kembali ke mirror sebelumnya"
  [ -f "$list.bak" ] && cp -f "$list.bak" "$list"
  apt_update
}

if node_ok; then
  echo ">> Node $(node -v) sudah siap, lewati pemasangan paket"
else
  echo ">> Menyegarkan daftar paket"
  # Tanpa full-upgrade: upgrade borongan menaikkan libc++ sementara node masih
  # menempel ABI lama, dan node langsung mati dengan "cannot locate symbol".
  timeout 120 dpkg --configure -a >/dev/null 2>&1 || true
  apt_update
  timeout 240 apt-get $APT_OPTS -f install -y >/dev/null 2>&1 || true

  basics=""
  command -v ssh >/dev/null 2>&1 || basics="$basics openssh"
  command -v git >/dev/null 2>&1 || basics="$basics git"
  command -v curl >/dev/null 2>&1 || basics="$basics curl"
  command -v tar >/dev/null 2>&1 || basics="$basics tar"
  command -v xz >/dev/null 2>&1 || basics="$basics xz-utils"
  # termux-api dipakai panel untuk membaca baterai; sysfs ditutup di Android.
  command -v termux-battery-status >/dev/null 2>&1 || basics="$basics termux-api"
  if [ -n "$basics" ]; then
    echo ">> Memasang paket dasar:$basics"
    timeout 300 pkg install -y $basics >/dev/null 2>&1 || true
  fi

  echo ">> Memasang Node.js"
  if ! node_ok; then
    timeout 300 pkg install -y nodejs-lts >/dev/null 2>&1 || timeout 300 pkg install -y nodejs >/dev/null 2>&1 || true
  fi

  if ! node_ok; then
    echo ">> Node.js tidak bisa jalan, memperbaiki paket node dan library-nya"
    missing_libs | sed 's/^/   library hilang: /'
    # Dua jenis kerusakan: libc++ (cannot locate symbol) dan ICU (libicui18n.so.NN
    # not found). Keduanya sembuh hanya kalau paket node dipasang ulang bersama
    # dependency-nya dari repo yang versinya cocok.
    repair_sources
    timeout 120 pkg remove -y nodejs nodejs-lts >/dev/null 2>&1 || true
    timeout 240 apt-get $APT_OPTS install --reinstall -y libc++ >/dev/null 2>&1 || true
    apt_update
    # Upgrade, bukan reinstall: kalau mirror basi, versi lama libicu tidak akan
    # pernah memenuhi soname yang diminta node baru.
    timeout 300 pkg upgrade -y libicu >/dev/null 2>&1 || timeout 240 apt-get $APT_OPTS install -y libicu >/dev/null 2>&1 || true
    timeout 240 apt-get $APT_OPTS -f install -y >/dev/null 2>&1 || true
    timeout 120 dpkg --configure -a >/dev/null 2>&1 || true
    for candidate in nodejs-lts nodejs; do
      timeout 300 pkg install -y "$candidate" >/dev/null 2>&1 && node_ok && break
    done
    # Masih gagal: paksa satu putaran lagi dengan dependency penuh.
    if ! node_ok; then
      repair_sources
      timeout 240 apt-get $APT_OPTS install -y --reinstall libicu libc++ >/dev/null 2>&1 || true
      timeout 300 apt-get $APT_OPTS install -y nodejs-lts >/dev/null 2>&1 || timeout 300 apt-get $APT_OPTS install -y nodejs >/dev/null 2>&1 || true
      timeout 240 apt-get $APT_OPTS -f install -y >/dev/null 2>&1 || true
      timeout 120 dpkg --configure -a >/dev/null 2>&1 || true
    fi
  fi

  if ! node_ok; then
    restore_extra_sources
    echo "Gagal: Node.js masih rusak setelah dipasang ulang." >&2
    missing="$(missing_libs | tr '\n' ' ')"
    [ -n "$missing" ] && echo "Library hilang: $missing" >&2
    echo "Coba perbaiki manual, lalu ulangi installer:" >&2
    echo "  termux-change-repo      # pilih mirror resmi" >&2
    echo "  pkg upgrade -y libicu libc++" >&2
    echo "  pkg remove nodejs nodejs-lts && pkg install nodejs-lts" >&2
    node -v 2>&1 | head -n 3 >&2
    exit 1
  fi

  echo "   Node $(node -v)"
  restore_extra_sources
fi

# Baterai di Android hanya bisa dibaca lewat Termux:API. Paketnya dipasang
# terpisah dari perbaikan Node supaya tetap terpasang walau Node sudah sehat.
if ! command -v termux-battery-status >/dev/null 2>&1; then
  echo ">> Memasang termux-api (baterai)"
  timeout 300 pkg install -y termux-api >/dev/null 2>&1 || true
fi
if command -v termux-battery-status >/dev/null 2>&1; then
  if ! termux-battery-status >/dev/null 2>&1; then
    echo "   termux-api terpasang. Pasang aplikasi Termux:API dari F-Droid agar baterai terbaca."
  fi
else
  echo "   termux-api gagal dipasang. Baterai akan tampil 'tidak tersedia'."
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  echo ">> Memasang cloudflared (tunnel publik)"
  timeout 300 pkg install -y cloudflared >/dev/null 2>&1 || true
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  # Repo Termux tidak selalu punya paketnya. Ambil rilis resmi Cloudflare.
  case "$(uname -m)" in
    aarch64|arm64*) cf_target="linux-arm64" ;;
    armv7*|armv8l|arm*) cf_target="linux-arm" ;;
    x86_64|amd64) cf_target="linux-amd64" ;;
    i*86) cf_target="linux-386" ;;
    *) cf_target="linux-arm" ;;
  esac
  echo "   unduh cloudflared $cf_target"
  curl -fsSL --connect-timeout 20 --max-time 180 -o "$PREFIX/bin/cloudflared" \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-$cf_target" \
    >/dev/null 2>&1 || rm -f "$PREFIX/bin/cloudflared"
  if [ -s "$PREFIX/bin/cloudflared" ]; then
    chmod +x "$PREFIX/bin/cloudflared"
  else
    echo "   cloudflared gagal dipasang, tunnel bisa diaktifkan nanti."
  fi
fi

cd "$APP_DIR" || exit 1

if deps_ok; then
  echo ">> Dependency npm sudah siap"
else
  echo ">> Memasang dependency npm"
  if ! npm install --omit=dev --no-audit --no-fund; then
    echo ">> npm install gagal, membersihkan node_modules lalu ulang"
    rm -rf node_modules
    if ! npm install --omit=dev --no-audit --no-fund; then
      echo "Gagal memasang dependency npm." >&2
      exit 1
    fi
  fi
fi

mkdir -p "$HOME_DIR/logs" "$HOME_DIR/backups"
chmod 700 "$HOME_DIR"

command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock >/dev/null 2>&1 || true

echo ">> Menyiapkan autostart Termux:Boot"
mkdir -p "$HOME/.termux/boot"
cp -f scripts/termux-boot.sh "$HOME/.termux/boot/whizyhome.sh"
chmod +x "$HOME/.termux/boot/whizyhome.sh"
echo "   Catatan: pasang add-on Termux:Boot dari F-Droid agar autostart berjalan."

chmod +x scripts/whizy.sh
bash scripts/whizy.sh restart

echo
PORT="$(cat "$HOME_DIR/panel.port" 2>/dev/null || echo "$PORT")"
echo "Panel lokal : http://127.0.0.1:$PORT"
# Satu HP biasanya punya dua alamat (WiFi dan hotspot). Semua dicetak supaya
# user tahu mana yang bisa dibuka dari perangkat lain. IP operator dilewati
# karena selalu ditolak dari luar.
for lan_ip in $(ip -4 addr show 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | grep -E '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)'); do
  echo "Panel jaringan: http://$lan_ip:$PORT"
done
echo "Login awal  : admin / admin123  (segera ganti di menu Ganti password)"
echo "Kontrol     : bash scripts/whizy.sh start|stop|restart|update|status|logs"
echo "Ganti port  : bash scripts/whizy.sh restart 3000"
echo "Update kode : bash scripts/whizy.sh update 3000"

#!/data/data/com.termux/files/usr/bin/bash
# Pemasangan WhizyHome di Termux.
set -u

export PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
export PATH="$PREFIX/bin:$PATH"
export LD_LIBRARY_PATH="$PREFIX/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export DEBIAN_FRONTEND=noninteractive

APP_DIR="${WHIZY_APP_DIR:-$HOME/whizyhome}"
HOME_DIR="${WHIZY_HOME:-$HOME/.whizyhome}"
PORT="${WHIZY_PORT:-8090}"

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

echo ">> Menyegarkan daftar paket"
# Tanpa full-upgrade: upgrade borongan menaikkan libc++ sementara node masih
# menempel ABI lama, dan node langsung mati dengan "cannot locate symbol".
dpkg --configure -a >/dev/null 2>&1 || true
apt-get update -y >/dev/null 2>&1 || pkg update -y >/dev/null 2>&1 || true
apt-get -f install -y >/dev/null 2>&1 || true

echo ">> Memasang paket dasar"
pkg install -y openssh git curl tar xz-utils >/dev/null 2>&1 || true

if ! node_ok; then
  echo ">> Memasang Node.js"
  pkg install -y nodejs-lts >/dev/null 2>&1 || pkg install -y nodejs >/dev/null 2>&1 || true
fi

if ! node_ok; then
  echo ">> Node.js tidak bisa jalan, memperbaiki paket node dan library-nya"
  # node bisa gagal link ke libc++ ("cannot locate symbol") atau ke ICU
  # ("libicui18n.so.NN not found"). Keduanya berarti paket node dan library
  # yang dipakainya tidak seversi. Solusi yang benar: buang kedua paket node,
  # pasang ulang library, baru pasang node lagi.
  pkg remove -y nodejs nodejs-lts >/dev/null 2>&1 || true
  apt-get install --reinstall -y libc++ libicu >/dev/null 2>&1 || pkg install -y libicu >/dev/null 2>&1 || true
  apt-get -f install -y >/dev/null 2>&1 || true
  dpkg --configure -a >/dev/null 2>&1 || true
  for candidate in nodejs-lts nodejs; do
    pkg install -y "$candidate" >/dev/null 2>&1 && node_ok && break
  done
fi

if ! node_ok; then
  echo "Gagal: Node.js masih rusak setelah dipasang ulang." >&2
  if command -v node >/dev/null 2>&1; then
    missing="$(ldd "$PREFIX/bin/node" 2>/dev/null | awk '/not found/{print $1}' | tr '\n' ' ')"
    [ -n "$missing" ] && echo "Library hilang: $missing" >&2
  fi
  echo "Coba perbaiki manual, lalu ulangi installer:" >&2
  echo "  pkg install -y libicu libc++" >&2
  echo "  pkg remove nodejs nodejs-lts && pkg install nodejs-lts" >&2
  node -v 2>&1 | head -n 3 >&2
  exit 1
fi

echo "   Node $(node -v)"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo ">> Memasang cloudflared (tunnel publik)"
  pkg install -y cloudflared >/dev/null 2>&1 || true
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  # Repo Termux tidak selalu punya paketnya. Ambil rilis resmi Cloudflare.
  case "$(uname -m)" in
    aarch64|arm64*) cf_arch=arm64 ;;
    armv7*|armv8l|arm*) cf_arch=arm ;;
    x86_64|amd64) cf_arch=amd64 ;;
    i*86) cf_arch=386 ;;
    *) cf_arch=arm ;;
  esac
  echo "   unduh cloudflared-linux-$cf_arch"
  curl -fsSL -o "$PREFIX/bin/cloudflared" \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$cf_arch" \
    >/dev/null 2>&1 || rm -f "$PREFIX/bin/cloudflared"
  if [ -s "$PREFIX/bin/cloudflared" ]; then
    chmod +x "$PREFIX/bin/cloudflared"
  else
    echo "   cloudflared gagal dipasang, tunnel bisa diaktifkan nanti."
  fi
fi

echo ">> Memasang dependency npm"
cd "$APP_DIR" || exit 1
if ! npm install --omit=dev --no-audit --no-fund; then
  echo ">> npm install gagal, membersihkan node_modules lalu ulang"
  rm -rf node_modules
  if ! npm install --omit=dev --no-audit --no-fund; then
    echo "Gagal memasang dependency npm." >&2
    exit 1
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
lan_ip="$(ip -4 addr show 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | grep -v '^127\.' | head -n 1)"
echo "Panel lokal : http://127.0.0.1:$PORT"
[ -n "$lan_ip" ] && echo "Panel WiFi  : http://$lan_ip:$PORT"
echo "Login awal  : admin / admin123  (segera ganti di menu Ganti password)"
echo "Kontrol     : bash scripts/whizy.sh start|stop|restart|status|logs"

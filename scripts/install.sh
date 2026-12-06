#!/data/data/com.termux/files/usr/bin/bash
# Pemasangan WhizyHome di Termux.
set -eu

APP_DIR="${WHIZY_APP_DIR:-$HOME/whizyhome}"
HOME_DIR="${WHIZY_HOME:-$HOME/.whizyhome}"
PORT="${WHIZY_PORT:-8090}"

echo "== WhizyHome installer =="

if [ ! -d "$APP_DIR" ]; then
  echo "Folder aplikasi $APP_DIR tidak ada. Clone repo lebih dulu:" >&2
  echo "  git clone https://github.com/Whiziy/whizyhome.git $APP_DIR" >&2
  exit 1
fi

echo ">> Memperbarui paket Termux"
pkg update -y >/dev/null 2>&1 || true

for pkg in nodejs-lts openssh git; do
  if ! command -v "${pkg%%-*}" >/dev/null 2>&1 && ! dpkg -s "$pkg" >/dev/null 2>&1; then
    echo ">> Memasang $pkg"
    pkg install -y "$pkg"
  fi
done

if ! command -v cloudflared >/dev/null 2>&1; then
  echo ">> Memasang cloudflared (tunnel publik)"
  pkg install -y cloudflared || echo "   cloudflared gagal dipasang, tunnel bisa diaktifkan nanti."
fi

echo ">> Memasang dependency npm"
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund

mkdir -p "$HOME_DIR/logs" "$HOME_DIR/backups"
chmod 700 "$HOME_DIR"

echo ">> Menyiapkan autostart Termux:Boot"
mkdir -p "$HOME/.termux/boot"
cp -f scripts/termux-boot.sh "$HOME/.termux/boot/whizyhome.sh"
chmod +x "$HOME/.termux/boot/whizyhome.sh"
echo "   Catatan: pasang add-on Termux:Boot dari F-Droid agar autostart berjalan."

chmod +x scripts/whizy.sh
bash scripts/whizy.sh start

echo
echo "Panel: http://127.0.0.1:$PORT"
echo "Login awal: admin / admin123  (segera ganti di menu Ganti password)"

#!/data/data/com.termux/files/usr/bin/bash
# Panel control for Termux.
set -u

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="${WHIZY_HOME:-$HOME/.whizyhome}"
PID_FILE="$HOME_DIR/panel.pid"
PORT_FILE="$HOME_DIR/panel.port"
LOG_FILE="$HOME_DIR/logs/panel.log"
DEFAULT_PORT=8080
PORT="${WHIZY_PORT:-$DEFAULT_PORT}"
# Panel harus bisa dibuka dari HP lain di WiFi yang sama, bukan cuma localhost.
HOST="${WHIZY_HOST:-0.0.0.0}"

mkdir -p "$HOME_DIR/logs"

valid_port() {
  case "${1:-}" in
    ''|*[!0-9]*) return 1 ;;
  esac
  [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

saved_port() {
  [ -f "$PORT_FILE" ] || return 1
  local value
  value="$(cat "$PORT_FILE" 2>/dev/null)"
  valid_port "$value" || return 1
  echo "$value"
}

active_port() {
  saved_port || echo "$PORT"
}

# Urutan: argumen perintah, lalu WHIZY_PORT, lalu port terakhir yang dipakai.
PORT_EXPLICIT=0
resolve_port() {
  local value=""
  case "${1:-}" in
    '') ;;
    -p|--port) value="${2:-}" ;;
    *) value="$1" ;;
  esac
  if [ -n "$value" ]; then
    if ! valid_port "$value"; then
      echo "Port '$value' tidak valid. Pakai angka 1-65535." >&2
      exit 2
    fi
    PORT="$value"
    PORT_EXPLICIT=1
    return 0
  fi
  [ -n "${WHIZY_PORT:-}" ] && return 0
  local saved
  saved="$(saved_port)" && PORT="$saved"
}

alive() {
  [ -f "$PID_FILE" ] || return 1
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null)"
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null
}

# Server mencetak sebabnya ke log (misal port bentrok). Tanpa ini
# user hanya melihat "gagal start" lalu browser menampilkan connection refused.
start_failure_hint() {
  local tail_log
  tail_log="$(tail -n 6 "$LOG_FILE" 2>/dev/null)"
  if [ -n "$tail_log" ]; then
    echo "$tail_log" | sed 's/^/   /' >&2
  fi
  if echo "$tail_log" | grep -q 'EADDRINUSE\|sudah dipakai'; then
    echo "   Port $PORT sedang dipakai proses lain. Hentikan pemakainya, lalu: bash scripts/whizy.sh start" >&2
  fi
  echo "   Log lengkap: $LOG_FILE" >&2
}

# Alamat yang bisa dibuka dari perangkat lain di WiFi yang sama.
lan_urls() {
  local lan_ip
  for lan_ip in $(ip -4 addr show 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | grep -E '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)'); do
    echo "Panel WiFi   di http://$lan_ip:$1"
  done
}

start() {
  if alive; then
    local running
    running="$(active_port)"
    # Port eksplisit yang berbeda berarti user ingin pindah port, bukan
    # sekadar menyalakan panel yang sudah hidup.
    if [ "$PORT_EXPLICIT" = 1 ] && [ "$PORT" != "$running" ]; then
      echo "Panel berjalan di port $running, pindah ke $PORT"
      stop
    else
      echo "Panel sudah berjalan (PID $(cat "$PID_FILE")) di port $running"
      echo "Ganti port: bash scripts/whizy.sh restart <port>"
      return 0
    fi
  fi
  if ! command -v node >/dev/null 2>&1; then
    echo "node tidak ditemukan. Jalankan scripts/install.sh lebih dulu." >&2
    return 1
  fi
  cd "$APP_DIR" || return 1
  WHIZY_HOME="$HOME_DIR" WHIZY_PORT="$PORT" WHIZY_HOST="$HOST" nohup node server.js >>"$LOG_FILE" 2>&1 &
  echo $! >"$PID_FILE"
  chmod 600 "$PID_FILE"
  sleep 2
  if alive; then
    echo "$PORT" >"$PORT_FILE"
    echo "Panel berjalan di http://127.0.0.1:$PORT (PID $(cat "$PID_FILE"))"
    # Hanya alamat privat yang dicetak: IP operator tidak bisa dibuka dari
    # perangkat lain dan hanya membingungkan.
    lan_urls "$PORT"
    return 0
  fi
  echo "Panel gagal start. Cek $LOG_FILE" >&2
  start_failure_hint
  return 1
}

# Aplikasi (9router dan lainnya) dijalankan detached, jadi mematikan panel
# tidak otomatis mematikan mereka. Panel biasanya sudah membersihkan sendiri;
# ini jaring pengaman kalau panel mati paksa atau handler-nya tidak sempat jalan.
stop_apps() {
  local dir="$HOME_DIR/run"
  [ -d "$dir" ] || return 0
  local file pid
  for file in "$dir"/*.pid; do
    [ -e "$file" ] || continue
    pid="$(cat "$file" 2>/dev/null)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
      for _ in $(seq 1 20); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.25
      done
      kill -0 "$pid" 2>/dev/null && { kill -KILL "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null; }
      echo "   aplikasi $(basename "$file" .pid) dihentikan"
    fi
    rm -f "$file"
  done
}

stop_tunnel() {
  local file="$HOME_DIR/tunnel.json"
  [ -f "$file" ] || return 0
  local pid
  pid="$(sed -n 's/.*"pid": *\([0-9][0-9]*\).*/\1/p' "$file" 2>/dev/null | head -n 1)"
  [ -n "$pid" ] || return 0
  kill -0 "$pid" 2>/dev/null || return 0
  # Hanya proses cloudflared yang dibunuh, supaya pid yang sudah dipakai ulang
  # oleh aplikasi lain tidak ikut kena.
  grep -qi cloudflared "/proc/$pid/cmdline" 2>/dev/null || return 0
  kill -TERM "$pid" 2>/dev/null
  echo "   tunnel cloudflared dihentikan"
}

stop() {
  if ! alive; then
    echo "Panel tidak berjalan."
    rm -f "$PID_FILE"
    stop_apps
    stop_tunnel
    return 0
  fi
  local pid
  pid="$(cat "$PID_FILE")"
  kill "$pid" 2>/dev/null
  for _ in $(seq 1 20); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
  rm -f "$PID_FILE"
  stop_apps
  stop_tunnel
  echo "Panel dihentikan."
}

status() {
  if alive; then
    echo "running pid=$(cat "$PID_FILE") port=$(active_port)"
    lan_urls "$(active_port)"
  else
    echo "stopped"
    return 1
  fi
}

# Update membuang perubahan lokal pada file yang dilacak git; salinannya
# disimpan sebagai patch dulu di ~/.whizyhome/backups.
update() {
  cd "$APP_DIR" || return 1
  command -v git >/dev/null 2>&1 || { echo "git tidak ditemukan." >&2; return 1; }
  if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
    mkdir -p "$HOME_DIR/backups"
    local patch="$HOME_DIR/backups/git-$(date +%Y%m%d-%H%M%S).patch"
    git diff >"$patch" 2>/dev/null || true
    echo "   perubahan lokal disimpan di $patch"
  fi
  echo ">> Mengambil versi terbaru dari GitHub"
  if ! git fetch --quiet origin main; then
    echo "Gagal fetch. Cek koneksi internet." >&2
    return 1
  fi
  if ! git reset --hard --quiet FETCH_HEAD; then
    echo "Gagal reset ke origin/main." >&2
    return 1
  fi
  echo "   sekarang di $(git rev-parse --short HEAD)"
  if [ -f package.json ] && [ ! -f node_modules/fastify/package.json ]; then
    npm install --omit=dev --no-audit --no-fund || true
  fi
}

case "${1:-status}" in
  start)
    shift
    resolve_port "$@"
    start
    ;;
  stop) stop ;;
  restart)
    shift
    resolve_port "$@"
    stop
    start
    ;;
  update)
    shift
    update || exit 1
    resolve_port "$@"
    stop
    start
    ;;
  status) status ;;
  logs) tail -n "${2:-50}" "$LOG_FILE" ;;
  *)
    echo "Pakai: whizy.sh start|stop|restart|update|status|logs [port]" >&2
    echo "Contoh: whizy.sh start 3000    whizy.sh update 3000" >&2
    exit 2
    ;;
esac

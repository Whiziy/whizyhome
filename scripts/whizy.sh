#!/data/data/com.termux/files/usr/bin/bash
# Panel control for Termux.
set -u

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="${WHIZY_HOME:-$HOME/.whizyhome}"
PID_FILE="$HOME_DIR/panel.pid"
LOG_FILE="$HOME_DIR/logs/panel.log"
PORT="${WHIZY_PORT:-8090}"

mkdir -p "$HOME_DIR/logs"

alive() {
  [ -f "$PID_FILE" ] || return 1
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null)"
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null
}

start() {
  if alive; then
    echo "Panel sudah berjalan (PID $(cat "$PID_FILE")) di port $PORT"
    return 0
  fi
  if ! command -v node >/dev/null 2>&1; then
    echo "node tidak ditemukan. Jalankan scripts/install.sh lebih dulu." >&2
    return 1
  fi
  cd "$APP_DIR" || return 1
  WHIZY_HOME="$HOME_DIR" WHIZY_PORT="$PORT" nohup node server.js >>"$LOG_FILE" 2>&1 &
  echo $! >"$PID_FILE"
  chmod 600 "$PID_FILE"
  sleep 2
  if alive; then
    echo "Panel berjalan di http://127.0.0.1:$PORT (PID $(cat "$PID_FILE"))"
    return 0
  fi
  echo "Panel gagal start. Cek $LOG_FILE" >&2
  return 1
}

stop() {
  if ! alive; then
    echo "Panel tidak berjalan."
    rm -f "$PID_FILE"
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
  echo "Panel dihentikan."
}

status() {
  if alive; then
    echo "running pid=$(cat "$PID_FILE") port=$PORT"
  else
    echo "stopped"
    return 1
  fi
}

case "${1:-status}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  logs) tail -n "${2:-50}" "$LOG_FILE" ;;
  *)
    echo "Pakai: whizy.sh start|stop|restart|status|logs" >&2
    exit 2
    ;;
esac

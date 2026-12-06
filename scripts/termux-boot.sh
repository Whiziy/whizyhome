#!/data/data/com.termux/files/usr/bin/bash
# Dipasang ke ~/.termux/boot/ supaya panel hidup setelah HP reboot.
set -u

APP_DIR="${WHIZY_APP_DIR:-$HOME/whizyhome}"
export WHIZY_HOME="${WHIZY_HOME:-$HOME/.whizyhome}"

command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock

sleep 5
cd "$APP_DIR" || exit 1
bash scripts/whizy.sh start >>"$WHIZY_HOME/logs/boot.log" 2>&1

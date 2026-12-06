const CMD_EXE = /(^|[\\/])cmd(\.exe)?$/i;

export function defaultShell() {
  if (process.env.WHIZY_SHELL) return process.env.WHIZY_SHELL;
  return process.platform === 'win32' ? 'cmd.exe' : 'sh';
}

export function shellArgs(shell, command) {
  if (CMD_EXE.test(shell)) return ['/d', '/s', '/c', command];
  return ['-c', command];
}

const CMD_EXE = /(^|[\\/])cmd(\.exe)?$/i;

export function defaultShell() {
  if (process.env.WHIZY_SHELL) return process.env.WHIZY_SHELL;
  return process.platform === 'win32' ? 'cmd.exe' : 'sh';
}

export function shellArgs(shell, command) {
  if (CMD_EXE.test(shell)) return ['/d', '/s', '/c', `"${command}"`];
  return ['-c', command];
}

/**
 * cmd.exe hanya mengerti tanda kutip mentah. Tanpa ini Node meng-escape
 * kutipnya menjadi \" dan cmd gagal dengan "filename syntax is incorrect".
 */
export function shellOptions(shell) {
  return CMD_EXE.test(shell) ? { windowsVerbatimArguments: true } : {};
}

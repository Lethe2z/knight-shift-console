'use strict';
// İşletim sistemine göre değişen işler: komut arama, süreç ağacını durdurma, görünür terminal açma. main.js, git-main.js ve agent-notice-main.js kullanır.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile, execFileSync } = require('child_process');

const IS_WIN = process.platform === 'win32';
const LINUX_TERMINALS = [['x-terminal-emulator', '-e'], ['gnome-terminal', '--'], ['konsole', '-e'], ['xfce4-terminal', '-x'], ['xterm', '-e']];

function isExecutable(file) {
  try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch (e) { return false; }
}

function findOnPath(name) {
  const dirs = [...String(process.env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  return dirs.filter(path.isAbsolute).map((dir) => path.join(dir, name)).find(isExecutable) || null;
}

function findOnWindows(name) {
  return new Promise((resolve) => {
    execFile('where.exe', [name], { windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const lines = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const found = ['.exe', '.cmd', '.bat']
        .map((ext) => lines.find((l) => l.toLowerCase().endsWith(ext)))
        .find(Boolean);
      resolve(found || lines[0] || null);
    });
  });
}

const findCommand = async (name) => (IS_WIN ? findOnWindows(name) : findOnPath(name));

// Mac ve Linux'ta ajan kendi süreç grubunda başlatılır (spawnCli: detached); durdurunca grubun tamamı durur.
function killGroup(pid) {
  try { process.kill(-pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
}

function killTree(pid) {
  if (!IS_WIN) return Promise.resolve().then(() => killGroup(pid));
  return new Promise((resolve, reject) => {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, (err) => (err ? reject(err) : resolve()));
  });
}

function killTreeSync(pid) {
  try {
    if (IS_WIN) execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else killGroup(pid);
  } catch (e) {
    /* süreç zaten bitmiş olabilir */
  }
}

const shellQuote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// Mac ve Linux: komutu kullanıcının terminalinde çalıştırır, bitince kabuk açık kalır. Komut boşsa yalnız klasörde terminal açılır.
function openPosixTerminal(args, cwd) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'knight-shift-')), 'terminal.command');
  fs.writeFileSync(file, ['#!/bin/sh', 'rm -rf "$(dirname "$0")"', `cd ${shellQuote(cwd || os.homedir())}`, args.map(shellQuote).join(' '), 'exec "${SHELL:-/bin/sh}"', ''].join('\n'), { mode: 0o700 });
  let command = ['open', '-a', 'Terminal', file];
  if (process.platform !== 'darwin') {
    const terminal = LINUX_TERMINALS.find(([name]) => findOnPath(name));
    if (!terminal) return false;
    command = [...terminal, file];
  }
  spawn(command[0], command.slice(1), { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  return true;
}

module.exports = { IS_WIN, findCommand, killTree, killTreeSync, openPosixTerminal };

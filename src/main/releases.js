'use strict';
// Sürüm paketlerinin adı ve içindeki yerler; updater.js kullanır. Paketleri shell/build.py üretir.
const PACKAGES = {
  'win32-x64': { asset: 'Knight-Shift-Console-win-x64.zip', root: 'Knight Shift', exe: 'Knight Shift.exe', node: 'node.exe' },
  'darwin-arm64': { asset: 'Knight-Shift-Console-mac-apple-silicon.zip', root: 'Knight Shift.app', exe: 'Contents/MacOS/Knight Shift', node: 'Contents/MacOS/node' },
  'darwin-x64': { asset: 'Knight-Shift-Console-mac-intel.zip', root: 'Knight Shift.app', exe: 'Contents/MacOS/Knight Shift', node: 'Contents/MacOS/node' },
  'linux-x64': { asset: 'Knight-Shift-Console-linux-x64.tar.gz', root: 'Knight Shift', exe: 'knight-shift', node: 'node' },
};

module.exports = { PACKAGES, current: PACKAGES[`${process.platform}-${process.arch}`] || null };

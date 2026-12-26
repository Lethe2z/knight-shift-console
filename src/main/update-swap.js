'use strict';
// Program kapanınca yeni sürümü yerine koyar ve programı yeniden açar. updater.js geçici klasöre kopyalayıp yeni
// paketteki node.exe ile çalıştırır: node update-swap.js <yeni klasör> <program klasörü> <exe adı> <beklenecek pid'ler> <başlık> <açıklama>
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const [source, target, exeName, pids, title, text] = process.argv.slice(2);
const EXIT_TIMEOUT_MS = 60 * 1000;
const RETRIES = 20; // kapanan programın dosyaları birkaç saniye kilitli kalabilir
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function isRunning(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

async function retry(action) {
  for (let i = 1; ; i++) {
    try { return action(); } catch (e) { if (i === RETRIES) throw e; }
    await sleep(500);
  }
}

// Yalnız paketteki adlar değişir; kullanıcının aynı klasöre koyduğu dosyalara dokunulmaz. Hata olursa eski sürüm geri gelir.
async function swap() {
  const names = fs.readdirSync(source);
  const old = (name) => path.join(target, name + '.old');
  const moved = [];
  try {
    for (const name of names) {
      fs.rmSync(old(name), { recursive: true, force: true });
      if (!fs.existsSync(path.join(target, name))) continue;
      await retry(() => fs.renameSync(path.join(target, name), old(name)));
      moved.push(name);
    }
    for (const name of names) fs.cpSync(path.join(source, name), path.join(target, name), { recursive: true });
  } catch (e) {
    for (const name of moved) {
      fs.rmSync(path.join(target, name), { recursive: true, force: true });
      fs.renameSync(old(name), path.join(target, name));
    }
    throw e;
  }
  for (const name of moved) fs.rmSync(old(name), { recursive: true, force: true });
}

// Program kapalıyken boş ekran kalmasın: yeni paketteki exe yalnız bir bekleme penceresi gösterir (shell/UpdateSplash.cs).
function showSplash() {
  const splash = spawn(path.join(source, exeName), ['--update-splash', String(process.pid), target, title, text], { cwd: source, detached: true, stdio: 'ignore' });
  splash.on('error', () => {}); // pencere açılamasa da kurulum sürer
  splash.unref();
}

(async () => {
  showSplash();
  const deadline = Date.now() + EXIT_TIMEOUT_MS;
  while (pids.split(',').map(Number).some(isRunning) && Date.now() < deadline) await sleep(200);
  try { await swap(); } catch (e) { fs.writeFileSync(path.join(__dirname, 'update.log'), String(e.stack)); }
  // Mac'te program Finder'ın yaptığı gibi açılır; yoksa Dock'ta ve bildirimlerde kendi kimliğiyle görünmez.
  const [command, args] = process.platform === 'darwin' ? ['open', ['-n', target]] : [path.join(target, exeName), []];
  spawn(command, args, { cwd: path.dirname(target), detached: true, stdio: 'ignore' }).unref();
})();

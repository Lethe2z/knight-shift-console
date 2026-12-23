'use strict';
// child_process.fork ile calisan sohbet sunucusu girisi.
// Ebeveyn -> {type:'start', host, maxClients}  | Ebeveyn kopunca cikis.
// Surec -> {type:'ready', port, password} | {type:'error', text} | {type:'stats', clients}
// Yalniz 'ws', 'crypto' ve kendi modullerini kullanir (fs, child_process yok).

const { tr } = require('../../shared/i18n');
const { createChatServer } = require('./chat-server');
const { generatePassword } = require('./chat-protocol');

// Sifre bu surecte uretilir; yalniz 'ready' mesajiyle ebeveyne verilir.
const PASSWORD = generatePassword();
let server = null;
let starting = false;

function send(obj) {
  // Kanal kapaliyken gonderim 'error' olayi firlatip sureci dusurmesin
  if (typeof process.send !== 'function' || !process.connected) return;
  try {
    process.send(obj, () => {
      /* kanal kapanmis olabilir; yoksay */
    });
  } catch {
    /* kanal kapanmis */
  }
}

async function handleStart(msg) {
  if (server || starting) return;
  starting = true;
  const host = msg.host === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
  const maxClients = Number.isInteger(msg.maxClients) ? msg.maxClients : undefined;
  try {
    server = createChatServer({
      password: PASSWORD,
      host,
      port: 0,
      maxClients,
      ownerFp: typeof msg.ownerFp === 'string' ? msg.ownerFp : undefined,
      onStats: (clients) => send({ type: 'stats', clients }),
    });
    const { port } = await server.start();
    send({ type: 'ready', port, password: PASSWORD });
  } catch {
    server = null;
    send({ type: 'error', text: tr('Sohbet sunucusu baslatilamadi') });
  } finally {
    starting = false;
  }
}

async function shutdown() {
  const s = server;
  server = null;
  if (s) {
    try {
      await s.stop();
    } catch {
      /* kapatma hatasi cikisi engellemesin */
    }
  }
}

process.on('message', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'start') handleStart(msg);
});

process.on('disconnect', () => {
  shutdown().finally(() => process.exit(0));
});

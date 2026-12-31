// Testes do servidor: token + passe do chat, quem pode entrar no Socket.io e a
// transcrição sobrevivendo a um reinício. Sobe o server.js de verdade numa
// porta própria, com chaves falsas do LiveKit (o token sai mesmo sem o
// LiveKit no ar; só a contagem de gente na sala que não é testada).
// Rodar: npm test

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { io } = require('socket.io-client');
const os = require('node:os');
const { cifrar, decifrar, trancarChave } = require('../cofre');

const PORT = 3990 + Math.floor(Math.random() * 9);
const URL = `http://localhost:${PORT}`;
const ENV = { ...process.env, PORT: String(PORT), LIVEKIT_URL: 'ws://127.0.0.1:1', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 'segredo-de-teste', COFRE_PASTA: fs.mkdtempSync(path.join(os.tmpdir(), 'cofre-')) };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
const sockets = [];

async function startServer() {
  server = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: ENV, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { await fetch(URL); return; } catch (e) { await wait(100); }
  }
  throw new Error('servidor não subiu');
}

function stopServer() {
  return new Promise((resolve) => {
    server.once('exit', resolve);
    server.kill('SIGTERM');
  });
}

async function token(roomId, name, space) {
  const res = await fetch(`${URL}/api/livekit-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId, name, space }),
  });
  return { status: res.status, body: await res.json() };
}

const decode = (jwtOrTicket) => JSON.parse(Buffer.from(jwtOrTicket.split('.')[jwtOrTicket.split('.').length === 3 ? 1 : 0], 'base64url'));

// cliente que (re)entra na sala a cada conexão, como o room.js faz
function client(ticket, memory = { transcribing: false }) {
  const events = [];
  const s = io(URL, { reconnectionDelay: 100, reconnectionDelayMax: 200 });
  ['transcript-state', 'transcript-line', 'chat-message'].forEach((ev) => s.on(ev, (d) => events.push([ev, d])));
  s.on('connect', () => s.emit('join-room', { ticket, transcribing: memory.transcribing }));
  sockets.push(s);
  return { s, events, memory };
}

const last = (events, name) => events.filter(([e]) => e === name).at(-1)?.[1];

before(startServer);
after(async () => {
  sockets.forEach((s) => s.close());
  if (server.exitCode === null) await stopServer();
  fs.rmSync(ENV.COFRE_PASTA, { recursive: true, force: true });
});

test('token traz passe do chat e permissão pra publicar atributos', async () => {
  const { status, body } = await token('reuniao', 'Ana');
  assert.equal(status, 200);
  assert.match(body.ticket, /^[\w-]+\.[\w-]+$/);
  const grant = decode(body.token).video;
  assert.equal(grant.room, 'reuniao');
  assert.equal(grant.canUpdateOwnMetadata, true);
});

test('ID da sala não diferencia maiúscula', async () => {
  const { body } = await token('ReUNIAO', 'Ana');
  assert.equal(decode(body.ticket).roomId, 'reuniao');
});

test('sala inválida é recusada', async () => {
  const { status, body } = await token('sala com espaço', 'Ana');
  assert.equal(status, 400);
  assert.equal(body.message, 'Sala inválida.');
});

test('PCBR: salas separadas das da Toca, e o chat também', async () => {
  const toca = await token('reuniao', 'Ana');
  const pcbr = await token('Reuniao', 'Beto', 'pcbr-nacional');
  assert.equal(pcbr.status, 200);
  assert.equal(decode(pcbr.body.token).video.room, 'pcbr-nacional:reuniao');
  assert.notEqual(decode(toca.body.token).video.room, decode(pcbr.body.token).video.room);

  const a = client(toca.body.ticket);
  const b = client(pcbr.body.ticket);
  const c = client((await token('reuniao', 'Caio', 'pcbr-nacional')).body.ticket);
  await wait(400);
  a.s.emit('chat-message', { text: 'só na Toca' });
  b.s.emit('chat-message', { text: 'só no PCBR' });
  await wait(300);
  const texts = (x) => x.events.filter(([e]) => e === 'chat-message').map(([, d]) => d.text);
  assert.deepEqual(texts(c), ['só no PCBR']);
  assert.deepEqual(texts(b), []);
});

test('endereço que não existe é recusado', async () => {
  const { status, body } = await token('reuniao', 'Ana', 'outra-coisa');
  assert.equal(status, 400);
  assert.equal(body.message, 'Endereço inválido.');
});

test('/pcbr-nacional abre e fica fora da pesquisa; a Toca não', async () => {
  const pcbr = await fetch(`${URL}/pcbr-nacional/`);
  assert.equal(pcbr.status, 200);
  assert.equal(pcbr.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await pcbr.text(), /data-space="pcbr-nacional"/);
  const semBarra = await fetch(`${URL}/pcbr-nacional`, { redirect: 'manual' });
  assert.equal(semBarra.headers.get('location'), '/pcbr-nacional/');
  const toca = await fetch(URL);
  assert.equal(toca.headers.get('x-robots-tag'), null);
});

// O PCBR tem uma cópia própria dos scripts (public/pcbr-nacional/js): todo
// elemento que eles procuram por id precisa existir na página do PCBR, e as
// duas páginas não podem carregar os scripts uma da outra.
test('página do PCBR tem todos os elementos que os scripts dela usam', () => {
  const pub = (...p) => path.join(__dirname, '..', 'public', ...p);
  const html = fs.readFileSync(pub('pcbr-nacional', 'index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const usados = new Set();
  for (const file of fs.readdirSync(pub('pcbr-nacional', 'js'))) {
    const src = fs.readFileSync(pub('pcbr-nacional', 'js', file), 'utf8');
    for (const m of src.matchAll(/(?:getElementById|\$)\('([a-z][\w-]*)'\)/g)) usados.add(m[1]);
  }
  const faltando = [...usados].filter((id) => !ids.has(id));
  assert.deepEqual(faltando, []);
  assert.ok(usados.size > 40, `só achou ${usados.size} ids nos scripts`);
  assert.match(html, /src="\/pcbr-nacional\/js\/abertura\.js"/); // é ele que liga o app.js
  assert.doesNotMatch(html, /src="\/js\//);
  const toca = fs.readFileSync(pub('index.html'), 'utf8');
  assert.doesNotMatch(toca, /pcbr-nacional/);
});

// A Toca (GoLive Mini) tem os mesmos recursos do PCBR com a própria cara:
// mesma checagem de ids, e todo arquivo que a página e os scripts apontam
// (css, ícones do app, figurinhas) precisa existir.
test('página da Toca tem todos os elementos e arquivos que os scripts usam', () => {
  const pub = (...p) => path.join(__dirname, '..', 'public', ...p);
  const html = fs.readFileSync(pub('index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const usados = new Set();
  const arquivos = new Set([...html.matchAll(/(?:href|src)="(\/[^"/][^"]*)"/g)].map((m) => m[1]));
  for (const file of fs.readdirSync(pub('js'))) {
    const src = fs.readFileSync(pub('js', file), 'utf8');
    for (const m of src.matchAll(/(?:getElementById|\$)\('([a-z][\w-]*)'\)/g)) usados.add(m[1]);
    for (const m of src.matchAll(/\['(bolha-[a-z-]+)'/g)) arquivos.add(`/stickers/${m[1]}.svg`);
  }
  const faltando = [...usados].filter((id) => !ids.has(id));
  assert.deepEqual(faltando, []);
  assert.ok(usados.size > 40, `só achou ${usados.size} ids nos scripts`);
  assert.ok([...arquivos].some((f) => f.startsWith('/stickers/')), 'não achou as figurinhas');
  const sumidos = [...arquivos].filter((f) => f !== '/socket.io/socket.io.js' && !fs.existsSync(pub(...f.split('/').filter(Boolean))));
  assert.deepEqual(sumidos, []);
  const manifest = JSON.parse(fs.readFileSync(pub('app', 'manifest.webmanifest'), 'utf8'));
  for (const i of manifest.icons) assert.ok(fs.existsSync(pub(...i.src.split('/').filter(Boolean))), i.src);
});

test('reação: joinha passa, texto qualquer não', async () => {
  const a = client((await token('reage', 'Ana')).body.ticket);
  const b = client((await token('reage', 'Beto')).body.ticket);
  const got = [];
  b.s.on('reaction', (d) => got.push(d.emoji));
  await wait(400);
  a.s.emit('reaction', { emoji: '👍' });
  a.s.emit('reaction', { emoji: 'spam' });
  a.s.emit('reaction', { emoji: '👏' });
  await wait(300);
  assert.deepEqual(got, ['👍', '👏']);
});

test('chat: nome vem do servidor e quem não tem passe não lê nem manda', async () => {
  const a = client((await token('chat1', 'Ana')).body.ticket);
  const b = client((await token('chat1', 'Beto')).body.ticket);
  const real = (await token('chat1', 'Ana')).body.ticket;
  const forged = client(real.split('.')[0] + '.' + 'x'.repeat(43));
  const old = io(URL); // formato antigo, sem passe
  sockets.push(old);
  const oldGot = [];
  old.on('chat-message', (d) => oldGot.push(d));
  old.on('connect', () => old.emit('join-room', { roomId: 'chat1', peerId: 'p', name: 'Ana' }));
  await wait(400);

  a.s.emit('chat-message', { text: 'oi', name: 'Chefe' });
  forged.s.emit('chat-message', { text: 'invasor' });
  old.emit('chat-message', { text: 'invasor 2' });
  await wait(300);

  const chats = b.events.filter(([e]) => e === 'chat-message').map(([, d]) => d);
  assert.deepEqual(chats.map((c) => [c.name, c.text]), [['Ana', 'oi']]);
  assert.equal(forged.events.length, 0);
  assert.equal(oldGot.length, 0);
});

test('lixo no socket não derruba o servidor nem chega na sala', async () => {
  const a = client((await token('lixo', 'Ana')).body.ticket);
  const b = client((await token('lixo', 'Beto')).body.ticket);
  const pointers = [];
  b.s.on('pointer', (d) => pointers.push(d));
  await wait(300);
  for (const ev of ['join-room', 'reaction', 'pointer', 'chat-message', 'transcript-toggle', 'transcript-line']) {
    a.s.emit(ev, null);
    a.s.emit(ev, 'texto');
    a.s.emit(ev, 7);
  }
  a.s.emit('pointer', { x: 1e9, y: 5 });
  a.s.emit('pointer', { x: 10, y: 5 });
  a.s.emit('chat-message', { text: 'sigo vivo' });
  await wait(300);
  assert.equal(server.exitCode, null);
  assert.deepEqual(pointers.map((p) => [p.x, p.y]), [[10, 5]]);
  assert.equal(last(b.events, 'chat-message').text, 'sigo vivo');
});

test('ata: computador transcreve o celular, mas só quem pediu ajuda', async () => {
  const pass = async (name) => (await token('ajuda', name)).body.ticket;
  const [tPc, tCel, tOutro] = [await pass('Thales'), await pass('Evaldo'), await pass('Adriana')];
  const [pc, cel, outro] = [tPc, tCel, tOutro].map((x) => client(x));
  await wait(300);
  cel.s.emit('transcript-needs', { on: true });
  pc.s.emit('transcript-toggle', { on: true });
  await wait(200);
  pc.s.emit('transcript-line', { text: 'fala do Evaldo', from: decode(tCel).identity });
  pc.s.emit('transcript-line', { text: 'inventada', from: decode(tOutro).identity });
  pc.s.emit('transcript-line', { text: 'inventada', from: { a: 1 } });
  await wait(300);
  const lines = (x) => x.events.filter(([e]) => e === 'transcript-line').map(([, d]) => [d.name, d.text]);
  assert.deepEqual(lines(outro), [['Evaldo', 'fala do Evaldo']]);
  assert.deepEqual(lines(cel), [['Evaldo', 'fala do Evaldo']]); // quem falou também recebe
});

test('quem inunda o chat é cortado, e os outros continuam falando', async () => {
  const a = client((await token('flood', 'Ana')).body.ticket);
  const b = client((await token('flood', 'Beto')).body.ticket);
  await wait(300);
  for (let i = 0; i < 100; i++) a.s.emit('chat-message', { text: `spam ${i}` });
  b.s.emit('chat-message', { text: 'oi' });
  await wait(300);
  assert.equal(b.events.filter(([e]) => e === 'chat-message').length, 12);
  assert.equal(last(a.events, 'chat-message').text, 'oi');
});

test('PCBR: a página só carrega coisa do próprio servidor', async () => {
  const res = await fetch(`${URL}/pcbr-nacional/`);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(res.headers.get('permissions-policy'), /camera=\(self\)/);
  const html = await res.text();
  assert.doesNotMatch(html, /(?:src|href)="https?:/);
  const pub = path.join(__dirname, '..', 'public');
  const css = fs.readFileSync(path.join(pub, 'pcbr-nacional', 'tokens.css'), 'utf8');
  const files = [...html.matchAll(/(?:src|href|srcset)="(\/pcbr-nacional\/[^"]+)"/g), ...css.matchAll(/url\((\/pcbr-nacional\/[^)]+)\)/g)].map((m) => m[1]);
  assert.deepEqual(files.filter((f) => !fs.existsSync(path.join(pub, f))), []);
});

test('PCBR: a abertura não atrasa nem trava a entrada', () => {
  const dir = path.join(__dirname, '..', 'public', 'pcbr-nacional');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  // nasce escondida: se o script falhar, ninguém fica preso atrás dela
  assert.match(html, /id="abertura"[^>]* hidden>/);
  const js = fs.readFileSync(path.join(dir, 'js', 'abertura.js'), 'utf8');
  // o que ele liga existe e já vem baixando desde o começo da página
  const liga = [...js.matchAll(/\['(\/[^']+\.js)'/g)].map((m) => m[1]);
  assert.equal(liga.length, 3);
  for (const src of liga) {
    assert.ok(html.includes(`load" href="${src}"`) || html.includes(`as="script" href="${src}"`), src);
    if (!src.startsWith('/socket.io')) assert.ok(fs.existsSync(path.join(dir, '..', src)), src);
  }
  const modulos = fs.readdirSync(path.join(dir, 'js')).filter((f) => f !== 'abertura.js');
  assert.deepEqual(modulos.filter((f) => !html.includes(`modulepreload" href="/pcbr-nacional/js/${f}"`)), []);
  for (const [, id] of js.matchAll(/'(ab-[a-z]+)'/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('transcrição continua depois de um reinício e estado velho não religa a sala', async () => {
  const ma = { transcribing: false };
  const mb = { transcribing: false };
  const a = client((await token('ata', 'Ana')).body.ticket, ma);
  const b = client((await token('ata', 'Beto')).body.ticket, mb);
  await wait(300);
  assert.equal(last(a.events, 'transcript-state').on, false);

  a.s.emit('transcript-toggle', { on: true });
  ma.transcribing = mb.transcribing = true;
  await wait(200);

  await stopServer(); // deploy no meio da chamada
  await startServer();
  await wait(800); // os clientes reconectam sozinhos

  b.s.emit('transcript-line', { text: 'depois do deploy' });
  await wait(300);
  const line = last(a.events, 'transcript-line');
  assert.deepEqual([line?.name, line?.text], ['Beto', 'depois do deploy']);

  a.s.emit('transcript-toggle', { on: false });
  ma.transcribing = mb.transcribing = false;
  await wait(200);
  const c = client((await token('ata', 'Caio')).body.ticket, { transcribing: true }); // voltou com estado velho
  await wait(300);
  assert.equal(last(c.events, 'transcript-state').on, false);
  assert.equal(last(a.events, 'transcript-state').on, false);
});

test('docs do PCBR: nada sai sem a senha certa', async () => {
  const api = `${URL}/pcbr-nacional/api/docs`;
  const [chave, id] = [Buffer.alloc(32, 5), 'c'.repeat(24)];
  const grava = (nome, dados) => fs.writeFileSync(path.join(ENV.COFRE_PASTA, `${nome}.bin`), dados);
  grava('chave', await trancarChave('abcd-efgh', chave));
  grava('indice', cifrar(chave, 'indice', Buffer.from(JSON.stringify({ assuntos: [{ arquivos: [{ id, tipo: 'audio', mime: 'audio/ogg', nome: 'a.opus' }] }], documentos: [] }))));
  grava(id, cifrar(chave, id, Buffer.from('0123456789')));
  const entrar = (senha) => fetch(`${api}/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha }) });
  assert.equal((await fetch(`${api}/indice`)).status, 401);
  assert.equal((await fetch(`${api}/arquivo/${'a'.repeat(24)}`)).status, 401);
  assert.equal((await fetch(`${api}/indice`, { headers: { cookie: `pcbr_docs=${'ab'.repeat(32)}` } })).status, 401);
  assert.equal((await fetch(`${URL}/cofre/pcbr-nacional/indice.bin`)).status, 404);
  assert.equal((await entrar('errada')).status, 401);
  assert.equal((await entrar({ a: 1 })).status, 401);
  const ok = await entrar('ABCD efgh');
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const headers = { cookie: cookie.split(';')[0] };
  assert.equal((await (await fetch(`${api}/indice`, { headers })).json()).assuntos.length, 1);
  const pedaco = await fetch(`${api}/arquivo/${id}`, { headers: { ...headers, range: 'bytes=2-4' } });
  assert.equal(pedaco.status, 206);
  assert.equal(await pedaco.text(), '234');
  for (let i = 0; i < 10; i++) await entrar('chute');
  assert.equal((await entrar('abcd-efgh')).status, 429);
});

test('cofre: arquivo mexido ou trocado não abre, e só tem .bin no repositório', () => {
  const chave = Buffer.alloc(32, 7);
  const pacote = cifrar(chave, 'a', Buffer.from('oi'));
  assert.equal(decifrar(chave, 'a', pacote).toString(), 'oi');
  assert.throws(() => decifrar(chave, 'b', pacote));
  pacote[pacote.length - 1] ^= 1;
  assert.throws(() => decifrar(chave, 'a', pacote));
  const nomes = fs.readdirSync(path.join(__dirname, '..', 'cofre', 'pcbr-nacional'));
  assert.deepEqual(nomes.filter((n) => !/^(indice|chave|[0-9a-f]{24})\.bin$/.test(n)), []);
});

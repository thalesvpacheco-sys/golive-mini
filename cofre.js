// "Docs e infos" do PCBR: material interno atrás de uma senha só (sem perfil).
// O repositório é público, então os arquivos moram criptografados em
// cofre/pcbr-nacional/ (feitos por tools/cofre.mjs) e só este servidor abre,
// depois da senha.
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { promisify } = require('util');
const express = require('express');
const rateLimit = require('express-rate-limit');

const scrypt = promisify(crypto.scrypt);
const PASTA = process.env.COFRE_PASTA || path.join(__dirname, 'cofre', 'pcbr-nacional'); // COFRE_PASTA: só pros testes
const ROTA = '/pcbr-nacional/api/docs';
const COOKIE = 'pcbr_docs';
const SESSAO_MS = 12 * 60 * 60 * 1000;

// AES-256-GCM: [iv 12][selo 16][dados]. O id entra na conta: trocar um
// arquivo pelo outro (ou mexer num byte) faz a abertura falhar.
function cifrar(chave, id, dados) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave, iv).setAAD(Buffer.from(id));
  const corpo = Buffer.concat([c.update(dados), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]);
}
function decifrar(chave, id, pacote) {
  const d = crypto.createDecipheriv('aes-256-gcm', chave, pacote.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(id)).setAuthTag(pacote.subarray(12, 28));
  return Buffer.concat([d.update(pacote.subarray(28)), d.final()]);
}

// A chave dos arquivos fica em chave.bin, trancada com a senha: [sal 16][pacote].
// Assim não precisa de variável no Render. Como qualquer um baixa o chave.bin,
// a senha tem que ser sorteada e longa (tools/cofre.mjs cobra).
const arrumar = (senha) => senha.toLowerCase().replace(/[^a-z0-9]/g, '');
const derivar = (senha, sal) => scrypt(arrumar(senha), sal, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
async function trancarChave(senha, chave) {
  const sal = crypto.randomBytes(16);
  return Buffer.concat([sal, cifrar(await derivar(senha, sal), 'chave', chave)]);
}
async function destrancarChave(senha, trancada) {
  const k = await derivar(senha, trancada.subarray(0, 16));
  try { return decifrar(k, 'chave', trancada.subarray(16)); } catch { return null; } // senha errada
}

function rotasDoCofre() {
  const rotas = express.Router();
  const ler = (id) => fs.readFile(path.join(PASTA, `${id}.bin`));
  const cookie = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: ROTA });
  // uma conferência de senha por vez: cada uma usa 32 MB de memória
  let fila = Promise.resolve();
  const conferir = (senha) => {
    const vez = fila.then(async () => destrancarChave(senha, await ler('chave')));
    fila = vez.catch(() => {});
    return vez;
  };

  rotas.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  // só as erradas contam: 10 por 15 minutos em cada endereço
  const tentativas = rateLimit({
    windowMs: 15 * 60_000, max: 10, skipSuccessfulRequests: true,
    message: { message: 'Muitas tentativas. Espere 15 minutos.' },
  });
  rotas.post('/entrar', tentativas, async (req, res) => {
    try {
      const chave = await conferir(typeof req.body?.senha === 'string' ? req.body.senha : '');
      if (!chave) return res.status(401).json({ message: 'Senha errada.' });
      // o servidor não guarda a chave: ela vai no cookie, que script nenhum lê.
      // Por isso a pessoa continua dentro quando o Render dorme e acorda.
      res.cookie(COOKIE, chave.toString('hex'), { ...cookie(req), maxAge: SESSAO_MS });
      res.json({ ok: true });
    } catch (e) {
      console.error('Cofre: não deu pra conferir a senha:', e.message);
      res.status(500).json({ message: 'Não deu pra entrar agora.' });
    }
  });
  rotas.post('/sair', (req, res) => { res.clearCookie(COOKIE, cookie(req)); res.json({ ok: true }); });

  // daqui pra baixo, só com a chave certa: é ela que abre o índice
  rotas.use(async (req, res, next) => {
    const valor = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!/^[0-9a-f]{64}$/.test(valor || '')) return res.status(401).json({ message: 'Digite a senha.' });
    try {
      const pacote = await ler('indice');
      req.chave = Buffer.from(valor, 'hex');
      try { req.indice = decifrar(req.chave, 'indice', pacote); } catch { return res.status(401).json({ message: 'Digite a senha.' }); }
      next();
    } catch (e) {
      console.error('Cofre: índice não abriu:', e.message);
      res.status(500).json({ message: 'Não deu pra abrir os documentos.' });
    }
  });

  rotas.get('/indice', (req, res) => res.type('json').send(req.indice));

  rotas.get('/arquivo/:id', async (req, res) => {
    const { id } = req.params;
    if (!/^[0-9a-f]{24}$/.test(id)) return res.sendStatus(404);
    try {
      const { assuntos, documentos } = JSON.parse(req.indice);
      const info = [...assuntos.flatMap((a) => a.arquivos), ...documentos].find((a) => a.id === id);
      if (!info) return res.sendStatus(404);
      const dados = decifrar(req.chave, id, await ler(id));
      const baixar = 'baixar' in req.query || info.tipo === 'documento';
      res.set({
        'Content-Type': info.mime,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': `${baixar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(info.nome)}`,
      });
      // o iPhone só toca áudio e vídeo se o servidor souber mandar em pedaços
      const pedaco = req.range(dados.length);
      if (pedaco === -1) return res.status(416).set('Content-Range', `bytes */${dados.length}`).end();
      if (Array.isArray(pedaco) && pedaco.type === 'bytes' && pedaco.length === 1) {
        const { start, end } = pedaco[0];
        return res.status(206).set('Content-Range', `bytes ${start}-${end}/${dados.length}`).end(dados.subarray(start, end + 1));
      }
      res.end(dados);
    } catch (e) {
      console.error('Cofre: arquivo não abriu:', e.message);
      res.sendStatus(500);
    }
  });
  return rotas;
}

module.exports = { rotasDoCofre, cifrar, decifrar, trancarChave, destrancarChave, PASTA, ROTA };

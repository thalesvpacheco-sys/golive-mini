// Monta o cofre de "Docs e infos" do PCBR: lê uma pasta de FORA do repositório
// e grava tudo criptografado em cofre/pcbr-nacional/. O repositório é público:
// aqui só entra arquivo .bin com nome sorteado, nunca o original nem a chave.
//
// Uso: node tools/cofre.mjs <pasta com o assuntos.json>
// A senha vem de COFRE_SENHA (.env, só nesta máquina). Trocar a senha = trocar
// no .env e rodar de novo. Com a mesma senha a chave é reaproveitada e só o que
// mudou é regravado (senão cada texto corrigido somaria 32 MB no git).
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { cifrar, decifrar, trancarChave, destrancarChave, PASTA } = createRequire(import.meta.url)('../cofre.js');
const origem = process.argv[2];
const senha = process.env.COFRE_SENHA || '';
// o cofre é público: senha curta dá pra descobrir por tentativa
if (!origem || !/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/.test(senha)) {
  console.error('Uso: node tools/cofre.mjs <pasta>, com COFRE_SENHA sorteada no .env (formato xxxx-xxxx-xxxx-xxxx)');
  process.exit(1);
}

const cadeado = path.join(PASTA, 'chave.bin');
const antiga = fs.existsSync(cadeado) ? await destrancarChave(senha, fs.readFileSync(cadeado)) : null;
const chave = antiga || crypto.randomBytes(32);

const TIPOS = {
  '.opus': ['audio', 'audio/ogg'], '.mp4': ['video', 'video/mp4'],
  '.jpg': ['imagem', 'image/jpeg'], '.webp': ['imagem', 'image/webp'],
  '.docx': ['documento', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
};
const ler = (...p) => fs.readFileSync(path.join(origem, ...p), 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, '');
const base = JSON.parse(ler('assuntos.json'));

// telefone não vai pra página: quem não tem nome no grupo vira "Sem nome 1, 2…"
const semNome = new Map();
const semTelefone = (texto) => texto.replace(/\+\d{2} \d{2} \d{4,5}-\d{4}/g, (tel) => {
  if (!semNome.has(tel)) semNome.set(tel, `Sem nome ${semNome.size + 1}`);
  return semNome.get(tel);
});

if (!antiga) fs.rmSync(PASTA, { recursive: true, force: true });
fs.mkdirSync(PASTA, { recursive: true });
const porCaminho = new Map();

// a última página do Ogg diz quantas amostras já tocaram (48 mil por segundo)
const duracao = (ogg) => Math.round(Number(ogg.readBigInt64LE(ogg.lastIndexOf('OggS') + 6)) / 48000);

function guardar(caminho) {
  const ext = path.extname(caminho);
  const [tipo, mime] = TIPOS[ext];
  const dados = fs.readFileSync(path.join(origem, caminho));
  const id = crypto.createHmac('sha256', chave).update(caminho).digest('hex').slice(0, 24);
  const destino = path.join(PASTA, `${id}.bin`);
  const igual = fs.existsSync(destino) && decifrar(chave, id, fs.readFileSync(destino)).equals(dados);
  if (!igual) fs.writeFileSync(destino, cifrar(chave, id, dados));
  const nome = path.basename(caminho, ext);
  const [, original, dia] = nome.match(/^(?:\d+ )?(.*?)(?: \((\d\d-\d\d) \w+\))?$/);
  const titulo = base.titulos?.[original] || original;
  const quem = tipo === 'audio' ? original.match(/^(Evaldo|Sindicato) /)?.[1] || 'Grupo' : undefined;
  const txt = `${caminho.slice(0, -ext.length)} - transcricao.txt`;
  let transcricao;
  // o começo do .txt é um cabeçalho (título, arquivo, aviso) até a linha vazia
  if (fs.existsSync(path.join(origem, txt))) transcricao = semTelefone(ler(txt).split('\n\n').slice(1).join('\n\n').trim());
  const arquivo = { id, tipo, mime, titulo, nome: `${original}${ext}`, quem, segundos: ext === '.opus' ? duracao(dados) : undefined, dia: dia?.replace('-', '/'), tamanho: dados.length, transcricao };
  porCaminho.set(caminho, arquivo);
  return arquivo;
}

const assuntos = base.assuntos.map(({ pasta, ...resto }) => ({
  ...resto,
  arquivos: fs.readdirSync(path.join(origem, pasta)).filter((f) => TIPOS[path.extname(f)]).sort().map((f) => guardar(`${pasta}/${f}`)),
}));
const documentos = base.documentos.map(guardar);

// fonte da ficha: "28-12 WA0061" vira o arquivo; outro texto fica como está
for (const a of assuntos) {
  a.fichas = (a.fichas || []).map(({ fonte, faltas, ...ficha }, i) => {
    const arquivo = [...porCaminho].find(([caminho]) => caminho.includes(`(${fonte})`))?.[1].id;
    if (!arquivo && /WA\d+$/.test(fonte)) throw new Error(`Fonte de ficha não existe: ${fonte}`);
    return { ...ficha, id: `${a.sigla}-${i + 1}`, num: i + 1, fonte: arquivo ? { arquivo } : { nome: fonte }, faltas: faltas.map((texto) => ({ texto })) };
  });
}

const conversa = [];
for (const linha of ler(base.conversa).split('\n')) {
  const m = linha.match(/^(\d\d\/\d\d)\/\d{4} (\d\d:\d\d) - (?:([^:]{1,60}): )?(.*)$/);
  if (m) conversa.push({ dia: m[1], hora: m[2], autor: m[3] && semTelefone(m[3]), texto: m[4] });
  else if (conversa.length) conversa.at(-1).texto += `\n${linha}`;
}
for (const msg of conversa) {
  const caminho = msg.texto.match(/^\s*\[ARQUIVO: (.+)\]$/m)?.[1];
  if (caminho) {
    msg.arquivo = porCaminho.get(caminho)?.id;
    if (!msg.arquivo) throw new Error(`Arquivo citado na conversa não existe: ${caminho}`);
  }
  msg.texto = semTelefone(msg.texto
    .replace(/^\s*\[ARQUIVO: .+\]$/m, '').replace(/^\s*\[TRANSCRIÇÃO: [\s\S]*?\]\s*$/m, '')
    .replace(/^.*\(arquivo anexado\)/m, '').replace(/[\u200e\u2068\u2069]/g, '')).trim();
}

if (!antiga) fs.writeFileSync(cadeado, await trancarChave(senha, chave));
const usados = new Set(['indice.bin', 'chave.bin', ...[...porCaminho.values()].map((f) => `${f.id}.bin`)]);
for (const f of fs.readdirSync(PASTA)) if (!usados.has(f)) fs.rmSync(path.join(PASTA, f));
const indice = {
  titulo: base.titulo, periodo: base.periodo, ordem: base.ordem, naoPostar: base.naoPostar,
  assuntos, documentos, conversa: conversa.filter((m) => m.texto || m.arquivo),
};
fs.writeFileSync(path.join(PASTA, 'indice.bin'), cifrar(chave, 'indice', Buffer.from(JSON.stringify(indice))));
console.log(`${porCaminho.size} arquivos, ${indice.conversa.length} mensagens, ${semNome.size} telefones trocados.`);

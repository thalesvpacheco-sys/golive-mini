// Docs e infos do PCBR: senha, arquivos com transcrição e a coluna de controle.
// O conteúdo vem do servidor depois da senha. O fichário e as anotações ficam
// no localStorage: só neste navegador.
import { icone } from './icones.js';

const API = '/pcbr-nacional/api/docs';
const KEY = 'pcbr-docs-controle';
const $ = (id) => document.getElementById(id);

// Tudo que vem do grupo entra como texto, nunca como HTML
function el(tag, props = {}, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...filhos.flat().filter((f) => f !== undefined && f !== null && f !== false));
  return n;
}
const simples = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let dados;
let atual = 'geral';
let controle = {};
try { controle = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* sem armazenamento */ }

/* ---------- Senha ---------- */
function mostrarPorta(erro = '') {
  dados = null;
  if (folha) { folha = null; pintarFolha(); }
  $('docs').classList.remove('buscando');
  pararSom();
  ['visor', 'ficha', 'roteiro'].forEach((id) => { if ($(id).open) $(id).close(); });
  $('controle').replaceChildren();
  $('docs').hidden = true;
  $('miolo').replaceChildren();
  $('porta').hidden = false;
  $('erro-senha').textContent = erro;
  $('senha').focus();
}

async function carregar() {
  const res = await fetch(`${API}/indice`);
  if (!res.ok) return mostrarPorta(res.status === 401 ? '' : (await res.json().catch(() => ({}))).message || 'Não deu pra abrir agora.');
  dados = await res.json();
  abrirFichario();
  $('titulo').textContent = `${dados.titulo} · ${dados.periodo}`;
  $('porta').hidden = true;
  $('docs').hidden = false;
  abrir(location.hash.slice(1));
}

$('form-senha').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = e.submitter || e.target.querySelector('button');
  botao.disabled = true;
  try {
    const res = await fetch(`${API}/entrar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: $('senha').value }),
    });
    if (!res.ok) {
      $('erro-senha').textContent = (await res.json().catch(() => ({}))).message || 'Não deu pra entrar agora.';
      $('senha').select();
      return;
    }
    $('senha').value = '';
    await carregar();
  } catch {
    $('erro-senha').textContent = 'Sem conexão. Tente de novo.';
  } finally {
    botao.disabled = false;
  }
});
$('sair').addEventListener('click', async () => {
  try {
    const res = await fetch(`${API}/sair`, { method: 'POST' });
    if (res.ok) mostrarPorta();
  } catch { /* sem conexão: continua dentro, em vez de fingir que saiu */ }
});

/* ---------- Fichário ---------- */
// Cada ficha é uma afirmação, com fonte, carimbo e o que falta. As que vêm do
// servidor são o ponto de partida; aqui fica só o que a pessoa mudou ou criou.
const KEY_FICHAS = 'pcbr-docs-fichas';
const CARIMBOS = { relato: 'Relato', prova: 'Tem prova', usar: 'Pode usar', nao: 'Não usar' };
const EXPLICA = { relato: 'Alguém contou', prova: 'Existe documento ou print', usar: 'Conferido e autorizado', nao: 'Fica fora do post' };
let guardadas = null; // { mudadas: {id: ficha}, apagadas: [id] }
let filtro = '';

const notas = (id) => (controle[id] ||= { notas: '' });
const deServidor = () => dados.assuntos.flatMap((a) => a.fichas.map((f) => ({ ...f, assunto: a.id })));
function fichas(assunto) {
  const base = deServidor();
  const ids = new Set(base.map((f) => f.id));
  const todas = [...base.map((f) => guardadas.mudadas[f.id] || f), ...Object.values(guardadas.mudadas).filter((f) => !ids.has(f.id))];
  const ordem = dados.assuntos.map((a) => a.id);
  return todas.filter((f) => !guardadas.apagadas.includes(f.id) && (!assunto || f.assunto === assunto))
    .sort((x, y) => ordem.indexOf(x.assunto) - ordem.indexOf(y.assunto) || x.num - y.num);
}
const sigla = (f) => `${dados.assuntos.find((a) => a.id === f.assunto).sigla}-${String(f.num).padStart(2, '0')}`;
// número novo nunca repete o de uma ficha apagada
const proximo = (assunto) => 1 + Math.max(0, ...[...deServidor(), ...Object.values(guardadas.mudadas)].filter((f) => f.assunto === assunto).map((f) => f.num));
const pendencias = (a) => fichas(a.id).flatMap((f) => f.faltas);
const faltam = (a) => pendencias(a).filter((p) => !p.feito).length;

function gravar(chave, valor) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    if ($('aviso-salvo')) $('aviso-salvo').textContent = 'Este navegador não deixou salvar. Copie o fichário antes de fechar.';
  }
}
const salvar = () => gravar(KEY, controle);
function guardarFicha(f) { guardadas.mudadas[f.id] = f; gravar(KEY_FICHAS, guardadas); }

function abrirFichario() {
  try { guardadas = JSON.parse(localStorage.getItem(KEY_FICHAS)); } catch { /* sem armazenamento */ }
  if (guardadas?.mudadas && guardadas.apagadas) return;
  guardadas = { mudadas: {}, apagadas: [] };
  // primeira vez: traz o que já estava no controle antigo
  for (const a of dados.assuntos) {
    const c = controle[a.id];
    if (!c) continue;
    for (const f of fichas(a.id)) {
      if (f.faltas.some((p) => c.feitas?.includes(p.texto))) guardadas.mudadas[f.id] = { ...f, faltas: f.faltas.map((p) => ({ ...p, feito: c.feitas.includes(p.texto) })) };
    }
    if (c.novas?.length) {
      const id = crypto.randomUUID?.() || `${Date.now()}-${a.id}`;
      guardadas.mudadas[id] = { id, num: proximo(a.id), assunto: a.id, texto: 'Pendências que já estavam no controle', carimbo: 'relato', fonte: {}, faltas: c.novas.map((texto) => ({ texto, feito: Boolean(c.feitas?.includes(texto)) })) };
    }
    if (c.andamento && c.andamento !== 'A começar') c.notas = [`Andamento: ${c.andamento}`, c.notas].filter(Boolean).join('\n');
  }
  gravar(KEY_FICHAS, guardadas);
  // o controle antigo já virou ficha: fica só a anotação, pra não migrar duas vezes
  controle = Object.fromEntries(Object.entries(controle).map(([id, c]) => [id, { notas: c.notas || '' }]));
  salvar();
}

// Alguma ficha mudou: atualiza os números e os avisos sem mexer no que a pessoa
// está lendo (transcrição aberta, rolagem)
function redesenhar() {
  desenharAssuntos();
  desenharControle();
  if ($('busca').value) return;
  const a = dados.assuntos.find((x) => x.id === atual);
  $('miolo').querySelector('[data-vivo="agora"]')?.replaceWith(blocoAgora(a));
  $('miolo').querySelectorAll('[data-vivo="frente"]').forEach((n) => n.replaceWith(frente(dados.assuntos.find((x) => x.id === n.dataset.id))));
  $('miolo').querySelectorAll('[data-fichas-de]').forEach((n) => n.replaceWith(fichasDe(n.dataset.fichasDe)));
}

// O que fazer agora: na visão geral, de tudo; no assunto, só dele
function blocoAgora(a) {
  const ordem = dados.assuntos.map((x) => x.id);
  const lista = fichas(a?.id).flatMap((f) => f.faltas.filter((p) => !p.feito).map((p) => ({ f, p })))
    .sort((x, y) => (x.p.ate || '9').localeCompare(y.p.ate || '9') || ordem.indexOf(x.f.assunto) - ordem.indexOf(y.f.assunto));
  return el('section', { className: 'agora b-agora', 'data-vivo': 'agora' },
    el('h2', {}, icone('calendar-clock'), 'O que fazer agora'),
    lista.length ? lista.slice(0, 4).map(({ f, p }) => pendencia(f, p, true)) : el('p', { className: 'agora__resto' }, 'Nenhuma pendência aberta aqui.'),
    lista.length > 4 && el('p', { className: 'agora__resto' }, `E mais ${lista.length - 4} nas gavetas.`));
}

// Fichas que saíram deste áudio ou print: tocar leva até ela na gaveta
function fichasDe(id) {
  return el('span', { className: 'etiquetas', 'data-fichas-de': id }, fichas().filter((f) => f.fonte.arquivo === id).map((f) => el('button', {
    type: 'button', className: `etiqueta etiqueta--${f.carimbo} num`, title: `${CARIMBOS[f.carimbo]}: ${f.texto}`, ariaLabel: `Ver a ficha ${sigla(f)}`, onclick: () => mostrarFicha(f),
  }, sigla(f))));
}

function piscar(n) {
  n.classList.remove('is-achada');
  void n.offsetWidth; // recomeça a animação
  n.classList.add('is-achada');
}
const estreita = () => matchMedia('(max-width: 1099px)').matches;
function mostrarFicha(f) {
  filtro = '';
  if (!estreita()) abrirPainel(true);
  else if (folha !== 'controle') abrirFolha('controle');
  desenharControle();
  moverGavetas([...abertas, f.assunto]);
  const n = $('controle').querySelector(`[data-ficha="${CSS.escape(f.id)}"]`);
  if (!n) return;
  // espera a gaveta abrir pra rolar até o lugar certo
  setTimeout(() => { n.scrollIntoView({ block: 'center', behavior: 'smooth' }); piscar(n); }, 380);
}

const dataCurta = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
const hoje = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
function detalhe(p) {
  const prazo = p.ate && (p.ate < hoje() ? `venceu em ${dataCurta(p.ate)}` : p.ate === hoje() ? 'é hoje' : `até ${dataCurta(p.ate)}`);
  return [p.quem && `com ${p.quem}`, prazo].filter(Boolean).join(', ');
}

function pendencia(f, p, comNumero) {
  return el('div', { className: `pendencia${p.ate && p.ate <= hoje() && !p.feito ? ' is-urgente' : ''}` },
    el('label', {},
      el('input', {
        type: 'checkbox', checked: Boolean(p.feito),
        onchange: (e) => {
          const feito = e.target.checked;
          guardarFicha({ ...f, faltas: f.faltas.map((x) => (x === p ? { ...x, feito } : x)) });
          redesenhar();
        },
      }),
      el('span', {}, p.texto, detalhe(p) && el('small', {}, detalhe(p)))),
    comNumero && el('button', { type: 'button', className: 'link num', ariaLabel: `Ver a ficha ${sigla(f)}`, onclick: () => mostrarFicha(f) }, sigla(f)));
}

function irPraFonte(f) {
  const arq = todos().find((x) => x.id === f.fonte.arquivo);
  if (arq.tipo !== 'audio') return ver(arq, f.fonte.seg);
  // mostra de onde saiu: vai até o áudio no meio da tela
  const achar = () => $('miolo').querySelector(`[data-som="${arq.id}"]`)?.closest('.audio');
  if (achar()) fecharFolha();
  else { $('busca').value = ''; abrir(dados.assuntos.find((a) => a.arquivos.includes(arq)).id, true); }
  const linha = achar();
  linha.scrollIntoView({ block: 'center', behavior: 'smooth' });
  piscar(linha);
  if (tocando?.id === arq.id) {
    som.currentTime = f.fonte.seg || 0;
    if (som.paused) tocar(arq);
    return;
  }
  tocar(arq);
  if (f.fonte.seg) som.addEventListener('loadedmetadata', () => { if (tocando?.id === arq.id) som.currentTime = f.fonte.seg; }, { once: true });
}

function cartao(f) {
  const arq = f.fonte.arquivo && todos().find((x) => x.id === f.fonte.arquivo);
  return el('article', { className: 'cartao', 'data-ficha': f.id },
    el('div', { className: 'cartao__topo' },
      el('h4', { className: 'num' }, sigla(f)),
      el('span', { className: `carimbo carimbo--${f.carimbo}` }, CARIMBOS[f.carimbo])),
    el('p', { className: 'cartao__texto' }, f.texto),
    f.carimbo === 'nao' && f.motivo && el('p', { className: 'cartao__motivo' }, f.motivo),
    f.faltas.map((p) => pendencia(f, p)),
    el('div', { className: 'cartao__pe' },
      arq ? el('button', { type: 'button', className: 'link', onclick: () => irPraFonte(f) },
        icone(arq.tipo === 'audio' ? 'headphones' : 'eye'), `${arq.tipo === 'audio' ? 'Ouvir' : 'Ver'} a fonte${f.fonte.seg ? `, perto de ${tempo(f.fonte.seg)}` : ''}`) : el('span', {}, f.fonte.nome || ''),
      el('button', { type: 'button', className: 'link', ariaLabel: `Mudar a ficha ${sigla(f)}`, onclick: () => editarFicha(f) }, icone('pencil'), 'Mudar')));
}

// Um arquivo de aço: uma gaveta por assunto. Entrar num assunto abre a dele.
let abertas = new Set();
function gaveta(a) {
  const suas = fichas(a.id);
  const aberta = abertas.has(a.id);
  const n = faltam(a);
  return el('div', { className: `gaveta${aberta ? ' is-aberta' : ''}`, 'data-gaveta': a.id },
    el('button', { type: 'button', className: 'gaveta__frente', ariaExpanded: String(aberta), onclick: () => moverGavetas(abertas.has(a.id) ? [...abertas].filter((x) => x !== a.id) : [...abertas, a.id]) },
      icone(a.icone),
      el('span', { className: 'gaveta__etiqueta' }, a.nome, el('small', { className: 'num' }, `${a.sigla} · ${suas.length} ${suas.length === 1 ? 'ficha' : 'fichas'}`)),
      n > 0 && el('span', { className: 'gaveta__falta num', title: `${n === 1 ? 'Falta' : 'Faltam'} ${n}` }, n),
      el('span', { className: 'gaveta__puxador' })),
    el('div', { className: 'gaveta__caixa', inert: !aberta }, el('div', { className: 'gaveta__dentro' },
      suas.length ? suas.map((f, i) => { const c = cartao(f); c.style.setProperty('--i', Math.min(i, 6)); return c; }) : el('p', { className: 'controle__nota' }, 'Vazia. Toque em “Fichar” num áudio ou print.'))));
}
function moverGavetas(ids) {
  abertas = new Set(ids);
  $('controle').querySelectorAll('.gaveta').forEach((g) => {
    const aberta = abertas.has(g.dataset.gaveta);
    g.classList.toggle('is-aberta', aberta);
    g.querySelector('.gaveta__frente').ariaExpanded = String(aberta);
    g.querySelector('.gaveta__caixa').inert = !aberta;
  });
}

function desenharControle() {
  const a = dados.assuntos.find((x) => x.id === atual);
  const todas = fichas();
  const rolagem = $('controle').scrollTop;
  const achadas = todas.filter((f) => f.carimbo === filtro);
  $('controle').replaceChildren(el('div', { className: 'controle__dentro' },
    el('div', { className: 'controle__topo folha__topo' }, el('h2', {}, icone('archive'), 'Fichário'),
      el('button', { type: 'button', className: 'pc-btn pc-btn--secondary', onclick: () => novaFicha() }, icone('plus'), 'Nova ficha'), fecharX()),
    el('select', { ariaLabel: 'Filtrar pelo carimbo', onchange: (e) => { filtro = e.target.value; desenharControle(); } },
      [['', 'Todos os carimbos'], ...Object.entries(CARIMBOS)].map(([v, nome]) => el('option', { value: v, selected: v === filtro }, `${nome} (${v ? todas.filter((f) => f.carimbo === v).length : todas.length})`))),
    filtro
      ? el('div', { className: 'cartoes' }, achadas.length ? achadas.map(cartao) : el('p', { className: 'controle__nota' }, 'Nenhuma ficha com esse carimbo.'))
      : el('div', { className: 'arquivo' }, dados.assuntos.map(gaveta)),
    el('button', { type: 'button', className: 'pc-btn pc-btn--primary', onclick: () => montarPost(a) }, icone('newspaper'), a ? 'Montar post deste assunto' : 'Montar post'),
    el('div', {}, el('h3', {}, el('label', { htmlFor: 'notas' }, a ? `Anotações de ${a.nome}` : 'Anotações gerais')),
      el('textarea', { id: 'notas', value: notas(a?.id || 'geral').notas, oninput: (e) => { notas(a?.id || 'geral').notas = e.target.value; salvar(); } })),
    el('button', { type: 'button', className: 'pc-btn pc-btn--secondary', onclick: (e) => copiar(e.currentTarget, textoDoFichario()) }, icone('copy'), 'Copiar fichário'),
    el('p', { className: 'controle__nota', id: 'aviso-salvo' }, 'Fica salvo só neste aparelho. Pra mandar pra alguém, copie.'),
  ));
  $('controle').scrollTop = rolagem;
}

// Abrir e fechar o fichário, como o Chat da sala. Fechado, o meio ocupa tudo.
const KEY_PAINEL = 'pcbr-docs-painel';
function abrirPainel(aberto) {
  $('docs').classList.toggle('sem-fichario', !aberto);
  pintarFolha();
  $('ver-fichario').ariaPressed = String(aberto);
  gravar(KEY_PAINEL, aberto);
}
$('ver-fichario').addEventListener('click', () => abrirPainel($('docs').classList.contains('sem-fichario')));

/* Celular: assuntos e fichário são folhas que sobem por cima. Abrir uma entra
   no histórico, pro "voltar" do aparelho fechar a folha em vez de sair daqui. */
let folha = null; // 'assuntos' | 'controle'
function pintarFolha() {
  const cel = estreita();
  for (const id of ['assuntos', 'controle']) {
    $(id).classList.toggle('is-em-cima', cel && folha === id);
    $(id).inert = cel ? folha !== id : id === 'controle' && $('docs').classList.contains('sem-fichario');
  }
  ['miolo', 'player'].forEach((id) => { $(id).inert = cel && Boolean(folha); });
  $('docs').querySelector('.topo').inert = cel && Boolean(folha);
  document.documentElement.classList.toggle('com-folha', cel && Boolean(folha));
  if (dados) desenharAbas();
}
function abrirFolha(id) {
  if (folha === id) return fecharFolha();
  history[folha ? 'replaceState' : 'pushState']({ folha: true }, '');
  folha = id;
  pintarFolha();
  $(id).focus({ preventScroll: true });
}
function fecharFolha() {
  if (!folha) return;
  folha = null;
  pintarFolha();
  if (history.state?.folha) history.back();
}
const fecharX = () => el('button', { type: 'button', className: 'pc-btn pc-btn--ghost pc-btn--icon so-folha', ariaLabel: 'Fechar', onclick: fecharFolha }, icone('x'));
$('fundo').addEventListener('click', fecharFolha);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && folha && !document.querySelector('dialog[open]')) fecharFolha(); });
matchMedia('(max-width: 1099px)').addEventListener('change', () => { if (folha) fecharFolha(); else pintarFolha(); });

// Arrastar o topo da folha pra baixo fecha: passou de 110px ou soltou rápido
for (const id of ['assuntos', 'controle']) {
  $(id).addEventListener('pointerdown', (e) => {
    if (!folha || e.button > 0 || !e.target.closest('.folha__topo') || e.target.closest('button')) return;
    const n = $(id);
    const y0 = e.clientY;
    const t0 = performance.now();
    let d = 0;
    const mover = (ev) => { d = Math.max(0, ev.clientY - y0); n.style.transition = 'none'; n.style.translate = `0 ${d}px`; };
    const soltar = (ev) => {
      removeEventListener('pointermove', mover);
      removeEventListener('pointerup', soltar);
      removeEventListener('pointercancel', soltar);
      n.style.transition = n.style.translate = '';
      if (ev.type === 'pointerup' && (d > 110 || (d > 30 && d / (performance.now() - t0) > 0.6))) fecharFolha();
    };
    addEventListener('pointermove', mover);
    addEventListener('pointerup', soltar);
    addEventListener('pointercancel', soltar);
  });
}

// O teclado do iPhone cobre a página em vez de encolher: o CSS sobe o diálogo
if (window.visualViewport) {
  const teclado = () => {
    const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1;
    const alto = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop);
    document.documentElement.style.setProperty('--teclado', `${Math.round((alto > 80 ? alto : 0) / z)}px`);
  };
  ['resize', 'scroll'].forEach((e) => visualViewport.addEventListener(e, teclado));
}

function desenharAbas() {
  const total = dados.assuntos.reduce((n, a) => n + faltam(a), 0);
  const buscando = $('docs').classList.contains('buscando');
  const onde = folha || (buscando ? 'busca' : ['geral', 'conversa'].includes(atual) ? atual : 'assuntos');
  const aba = (id, nome, qual, agir, n) => el('button', { type: 'button', className: 'aba', 'data-aba': id, 'aria-current': onde === id ? 'true' : undefined, onclick: agir },
    el('span', { className: 'aba__icone' }, icone(qual), n > 0 && el('span', { className: 'aba__n num' }, n, el('span', { className: 'sr-only' }, ' pendências'))), nome);
  $('abas').replaceChildren(
    aba('geral', 'Início', 'layout-grid', () => irPara('geral')),
    aba('assuntos', 'Assuntos', 'menu', () => abrirFolha('assuntos')),
    aba('controle', 'Fichário', 'archive', () => abrirFolha('controle'), total),
    aba('conversa', 'Conversa', 'message-square', () => irPara('conversa')),
    aba('busca', 'Buscar', 'search', () => {
      const era = $('docs').classList.contains('buscando') && !folha;
      fecharFolha();
      if (era) { $('docs').classList.remove('buscando'); if ($('busca').value) { $('busca').value = ''; abrir(atual); } else desenharAbas(); return; }
      $('docs').classList.add('buscando');
      desenharAbas();
      $('busca').focus({ preventScroll: true }); // dentro do toque, senão o iPhone não abre o teclado
    }),
  );
}
// Tocar na aba onde já se está volta pro topo
function irPara(id) {
  if (id === atual && !$('busca').value && !folha) return scrollTo({ top: 0, behavior: 'smooth' });
  $('busca').value = '';
  abrir(id, true);
}
history.scrollRestoration = 'manual';
const rolagens = {};
addEventListener('popstate', () => {
  if (!dados) return;
  if (folha) { folha = null; pintarFolha(); }
  const id = location.hash.slice(1) || 'geral';
  if (id === atual) return;
  $('busca').value = '';
  abrir(id);
  if (estreita()) scrollTo(0, rolagens[id] || 0);
});
try { if (localStorage.getItem(KEY_PAINEL) === 'false') abrirPainel(false); } catch { /* sem armazenamento */ }

async function copiar(botao, texto) {
  const rotulo = botao.lastChild; // o texto vem depois do ícone
  const nome = rotulo.textContent;
  let deu = true;
  try { await navigator.clipboard.writeText(texto); } catch { deu = false; }
  rotulo.textContent = deu ? 'Copiado' : 'Não deu pra copiar';
  setTimeout(() => { rotulo.textContent = nome; }, 2000);
}

function textoDoFichario() {
  const partes = dados.assuntos.map((a) => {
    const linhas = fichas(a.id).flatMap((f) => [`${sigla(f)} [${CARIMBOS[f.carimbo]}] ${f.texto}${f.carimbo === 'nao' && f.motivo ? ` (${f.motivo})` : ''}`,
      ...f.faltas.map((p) => `   ${p.feito ? '[x]' : '[ ]'} ${p.texto}${detalhe(p) ? ` (${detalhe(p)})` : ''}`)]);
    const n = notas(a.id).notas.trim();
    return (linhas.length || n) && [a.nome.toUpperCase(), ...linhas, n && `Anotações: ${n}`].filter(Boolean).join('\n');
  });
  const geral = notas('geral').notas.trim();
  return [`${dados.titulo}: fichário em ${new Date().toLocaleDateString('pt-BR')}`, ...partes, geral && `Anotações gerais: ${geral}`].filter(Boolean).join('\n\n');
}

// Só entra "Pode usar", e só a afirmação: nem a fala, nem quem falou.
function montarPost(a) {
  const boas = fichas(a?.id).filter((f) => f.carimbo === 'usar');
  const fora = fichas(a?.id).length - boas.length;
  $('roteiro-aviso').textContent = boas.length
    ? `${boas.length === 1 ? 'Entrou 1 ficha' : `Entraram ${boas.length} fichas`} com o carimbo “Pode usar”. ${fora === 1 ? 'Ficou 1 de fora.' : `Ficaram ${fora} de fora.`} Confira se nada identifica alguém.`
    : 'Nenhuma ficha tem o carimbo “Pode usar”. Confira uma ficha, troque o carimbo dela em “Mudar” e volte aqui.';
  $('roteiro-texto').value = dados.assuntos.map((x) => {
    const suas = boas.filter((f) => f.assunto === x.id);
    return suas.length && [x.nome, ...suas.map((f) => `- ${f.texto}`)].join('\n');
  }).filter(Boolean).join('\n\n');
  $('roteiro-texto').hidden = $('roteiro-copiar').hidden = !boas.length;
  $('roteiro').showModal();
}
$('roteiro-fechar').addEventListener('click', () => $('roteiro').close());
$('roteiro-copiar').addEventListener('click', (e) => copiar(e.currentTarget, $('roteiro-texto').value));

/* Criar e mudar ficha */
let rascunho = null;
const frasesDe = (texto) => texto.match(/[^.!?…]+[.!?…]*\s*/g) || [texto];

function novaFicha(arq) {
  const dono = arq && dados.assuntos.find((a) => a.arquivos.includes(arq));
  const assunto = dono?.id || dados.assuntos.find((a) => a.id === atual)?.id || dados.assuntos[0].id;
  editarFicha({ id: '', assunto, texto: '', carimbo: 'relato', fonte: arq ? { arquivo: arq.id } : {}, faltas: [] });
}

function editarFicha(f) {
  rascunho = f;
  const arq = f.fonte.arquivo && todos().find((x) => x.id === f.fonte.arquivo);
  $('ficha-nome').textContent = f.id ? `Ficha ${sigla(f)}` : arq ? `Fichar: ${arq.titulo}` : 'Nova ficha';
  const frases = !f.id && arq?.transcricao ? frasesDe(arq.transcricao) : [];
  $('ficha-frases-caixa').hidden = !frases.length;
  let antes = 0;
  $('ficha-frases').replaceChildren(...frases.map((t) => {
    const b = el('button', { type: 'button', ariaPressed: 'false', 'data-pos': String(antes / arq.transcricao.length), onclick: (e) => { e.currentTarget.ariaPressed = String(e.currentTarget.ariaPressed !== 'true'); } }, t);
    antes += t.length;
    return b;
  }));
  $('ficha-assunto').replaceChildren(...dados.assuntos.map((a) => el('option', { value: a.id, selected: a.id === f.assunto }, a.nome)));
  $('ficha-assunto').disabled = Boolean(f.id); // o número é do assunto
  $('ficha-texto').value = f.texto;
  $('ficha-carimbos').replaceChildren(...Object.entries(CARIMBOS).map(([v, nome]) => el('label', {},
    el('input', { type: 'radio', name: 'carimbo', value: v, checked: v === f.carimbo, onchange: mostrarMotivo }), el('span', {}, nome, el('small', {}, EXPLICA[v])))));
  $('ficha-motivo').value = f.motivo || '';
  $('ficha-faltas').replaceChildren(...f.faltas.map(linhaDeFalta));
  $('ficha-apagar').hidden = !f.id;
  $('ficha-apagar').textContent = 'Apagar ficha';
  mostrarMotivo();
  $('ficha').showModal();
  $('ficha').querySelector('.visor__corpo').scrollTop = 0;
  // mudar uma ficha no celular não abre o teclado em cima dela
  if (!frases.length && !(f.id && estreita())) $('ficha-texto').focus();
}
const carimboEscolhido = () => $('ficha-carimbos').querySelector(':checked').value;
function mostrarMotivo() { $('ficha-motivo-caixa').hidden = carimboEscolhido() !== 'nao'; }
function linhaDeFalta(p = {}) {
  const linha = el('div', { className: 'falta', 'data-feito': p.feito ? '1' : '' },
    el('input', { className: 'pc-input', name: 'texto', value: p.texto || '', maxLength: 200, placeholder: 'O que falta', ariaLabel: 'O que falta' }),
    el('input', { className: 'pc-input', name: 'quem', value: p.quem || '', maxLength: 60, placeholder: 'Com quem', ariaLabel: 'Com quem' }),
    el('input', { className: 'pc-input', name: 'ate', type: 'date', value: p.ate || '', ariaLabel: 'Até quando' }),
    el('button', { type: 'button', className: 'pc-btn pc-btn--ghost pc-btn--icon', ariaLabel: 'Tirar esta pendência', onclick: () => linha.remove() }, icone('x')));
  return linha;
}
$('ficha-mais').addEventListener('click', () => { const l = linhaDeFalta(); $('ficha-faltas').append(l); l.querySelector('input').focus(); });
$('ficha-fechar').addEventListener('click', () => $('ficha').close());
$('ficha-apagar').addEventListener('click', (e) => {
  if (e.currentTarget.textContent === 'Apagar ficha') { e.currentTarget.textContent = 'Toque de novo pra apagar'; return; }
  guardadas.apagadas.push(rascunho.id);
  gravar(KEY_FICHAS, guardadas);
  $('ficha').close();
  redesenhar();
});
$('ficha-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = $('ficha-texto').value.trim();
  if (!texto) { $('ficha-texto').value = ''; $('ficha-texto').reportValidity(); return; }
  const f = { ...rascunho, texto, assunto: $('ficha-assunto').value, carimbo: carimboEscolhido(), motivo: $('ficha-motivo').value.trim() };
  f.faltas = [...$('ficha-faltas').children].map((l) => {
    const campo = (n) => l.querySelector(`[name=${n}]`).value.trim();
    return { texto: campo('texto'), quem: campo('quem'), ate: campo('ate'), feito: l.dataset.feito === '1' };
  }).filter((p) => p.texto);
  const marcadas = [...$('ficha-frases').querySelectorAll('[aria-pressed="true"]')];
  if (marcadas.length) {
    const arq = todos().find((x) => x.id === f.fonte.arquivo);
    // minuto aproximado: a posição da frase no texto, na mesma proporção do áudio
    f.fonte = { ...f.fonte, trecho: marcadas.map((b) => b.textContent.trim()).join(' '), seg: Math.max(0, Math.floor(Number(marcadas[0].dataset.pos) * (arq.segundos || 0)) - 2) };
  }
  if (!f.id) {
    f.num = proximo(f.assunto);
    f.id = crypto.randomUUID?.() || `${Date.now()}`;
  }
  guardarFicha(f);
  $('ficha').close();
  redesenhar();
  mostrarFicha(f);
  avisar(`Ficha ${sigla(f)} guardada`);
});
let avisoSome;
function avisar(texto) {
  $('aviso').textContent = texto;
  $('aviso').hidden = false;
  clearTimeout(avisoSome);
  avisoSome = setTimeout(() => { $('aviso').hidden = true; }, 3000);
}

/* ---------- Assuntos ---------- */
function desenharAssuntos() {
  const item = (id, nome, detalhe, qual) => el('button', {
    type: 'button', className: 'assunto', 'aria-current': id === atual && !$('busca').value ? 'page' : undefined,
    onclick: () => { $('busca').value = ''; abrir(id, true); },
  }, icone(qual), el('span', {}, nome, el('small', {}, detalhe)));
  desenharAbas();
  $('assuntos').replaceChildren(
    el('div', { className: 'folha__topo so-folha' }, el('h2', {}, 'Assuntos'), fecharX()),
    item('geral', 'Visão geral', 'O que usar e o que falta', 'layout-grid'),
    ...dados.assuntos.map((a) => {
      const n = faltam(a);
      return item(a.id, a.nome, [((q) => `${q} ${q === 1 ? 'ficha' : 'fichas'}`)(fichas(a.id).length), n && `${n === 1 ? 'falta' : 'faltam'} ${n}`].filter(Boolean).join(' · '), a.icone);
    }),
    item('conversa', 'Conversa completa', `${dados.conversa.length} mensagens`, 'message-square'),
  );
}

function abrir(id, focar) {
  const antes = atual;
  rolagens[antes] = scrollY;
  atual = ['geral', 'conversa', ...dados.assuntos.map((a) => a.id)].includes(id) ? id : 'geral';
  // trocar de tela entra no histórico; vindo de uma folha, ocupa o lugar dela
  history[focar && atual !== antes && !history.state?.folha ? 'pushState' : 'replaceState'](null, '', atual === 'geral' ? location.pathname : `#${atual}`);
  if (!$('busca').value && focar) $('docs').classList.remove('buscando');
  if (folha) { folha = null; pintarFolha(); }
  desenharAssuntos();
  filtro = '';
  desenharControle();
  void $('controle').offsetWidth; // desenha como estava, pra gaveta abrir animada
  moverGavetas([atual].filter((x) => dados.assuntos.some((y) => y.id === x)));
  const a = dados.assuntos.find((x) => x.id === atual);
  $('onde').textContent = a ? a.nome : atual === 'conversa' ? 'Conversa completa' : dados.titulo;
  $('miolo').replaceChildren(...(a ? telaAssunto(a) : atual === 'conversa' ? telaConversa() : telaGeral()));
  atualizarSom();
  $('miolo').scrollTop = 0;
  $('controle').scrollTop = 0;
  if (!focar) return;
  $('miolo').focus({ preventScroll: true });
  if (estreita()) scrollTo(0, 0);
}

/* ---------- Miolo ---------- */
const lista = (tag, itens) => el(tag, { className: 'lista' }, itens.map((x) => el('li', {}, x)));
const titulo = (t) => el('h1', { className: 'pc-h1' }, t);
const tempo = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fonte = (f) => `${API}/arquivo/${f.id}`;
const todos = () => dados.assuntos.flatMap((a) => a.arquivos);
const desenho = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`; return t.content; };
const PLAY = '<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z"/>';
const PAUSA = '<rect x="6" y="5" width="4.5" height="14" rx="1"/><rect x="13.5" y="5" width="4.5" height="14" rx="1"/>';

function marcar(texto, busca) {
  const i = busca ? texto.toLowerCase().indexOf(busca.toLowerCase()) : -1;
  return i < 0 ? [texto] : [texto.slice(0, i), el('mark', {}, texto.slice(i, i + busca.length)), texto.slice(i + busca.length)];
}

/* Um player só: continua tocando enquanto a pessoa lê ou troca de assunto */
const som = new Audio();
som.preload = 'none';
let tocando = null;
function tocar(f) {
  if (tocando?.id === f.id) return som.paused ? som.play().catch(() => {}) : som.pause();
  tocando = f;
  const vel = som.playbackRate;
  som.src = fonte(f);
  som.defaultPlaybackRate = vel;
  som.playbackRate = vel;
  $('player-nome').textContent = f.titulo;
  $('player-quem').textContent = f.quem;
  $('player').hidden = false;
  document.body.classList.add('com-player');
  som.play().catch(() => {}); // o erro de verdade chega no evento 'error'
  atualizarSom();
}
function pararSom() {
  som.pause();
  som.removeAttribute('src');
  tocando = null;
  $('player').hidden = true;
  document.body.classList.remove('com-player');
  atualizarSom();
}
function atualizarSom() {
  const ativo = tocando && !som.paused;
  document.querySelectorAll('[data-som]').forEach((b) => {
    const este = b.dataset.som === tocando?.id;
    b.replaceChildren(desenho(este && ativo ? PAUSA : PLAY));
    b.ariaLabel = `${este && ativo ? 'Pausar' : 'Ouvir'}: ${b.dataset.titulo}`;
    b.closest('.audio').classList.toggle('is-atual', este);
  });
  $('player-botao').replaceChildren(desenho(ativo ? PAUSA : PLAY));
  $('player-botao').ariaLabel = ativo ? 'Pausar' : 'Tocar';
}
function andarSom() {
  if (!tocando || som.error) return;
  const total = tocando.segundos || som.duration || 0;
  $('player-barra').max = total;
  $('player-barra').value = som.currentTime;
  $('player-barra').setAttribute('aria-valuetext', `${tempo(som.currentTime)} de ${tempo(total)}`);
  $('player-tempo').textContent = `${tempo(som.currentTime)} / ${tempo(total)}`;
}
['play', 'pause', 'ended'].forEach((e) => som.addEventListener(e, atualizarSom));
['timeupdate', 'loadedmetadata', 'emptied'].forEach((e) => som.addEventListener(e, andarSom));
som.addEventListener('error', () => { if (tocando) $('player-tempo').textContent = 'Este aparelho não conseguiu tocar. Leia a transcrição ou baixe.'; });
$('player-botao').addEventListener('click', () => tocando && tocar(tocando));
$('player-barra').addEventListener('input', (e) => { som.currentTime = Number(e.target.value); });
$('player-vel').addEventListener('click', (e) => {
  som.playbackRate = { 1: 1.5, 1.5: 2, 2: 1 }[som.playbackRate] || 1;
  e.currentTarget.textContent = `${String(som.playbackRate).replace('.', ',')}x`;
});
$('player-fechar').addEventListener('click', pararSom);

function audio(f, busca) {
  const longa = !busca && f.transcricao.length > 190;
  const fala = el('p', { className: `audio__fala${longa ? ' is-curta' : ''}` }, marcar(f.transcricao, busca));
  return el('article', { className: 'audio' },
    el('button', { type: 'button', className: 'audio__play', 'data-som': f.id, 'data-titulo': f.titulo, onclick: () => tocar(f) }, desenho(PLAY)),
    el('div', { className: 'audio__corpo' },
      el('h3', {}, marcar(f.titulo, busca)),
      el('p', { className: 'audio__info num' }, `${f.quem} · ${f.dia} · ${tempo(f.segundos)}`),
      fala,
      el('div', { className: 'audio__acoes' },
        longa && el('button', {
          type: 'button', ariaExpanded: 'false',
          onclick: (e) => { const curta = fala.classList.toggle('is-curta'); e.currentTarget.ariaExpanded = String(!curta); e.currentTarget.firstChild.textContent = curta ? 'Ler tudo' : 'Ler menos'; },
        }, 'Ler tudo', icone('chevron-down')),
        el('a', { href: `${fonte(f)}?baixar`, download: f.nome, ariaLabel: `Baixar: ${f.titulo}` }, icone('download'), 'Baixar'),
        el('button', { type: 'button', ariaLabel: `Fichar: ${f.titulo}`, onclick: () => novaFicha(f) }, icone('stamp'), 'Fichar'),
        fichasDe(f.id))));
}

let aberto = null;
function ver(f, seg) {
  aberto = f;
  const video = f.tipo === 'video';
  if (video) som.pause();
  $('visor-nome').textContent = f.titulo;
  $('visor-baixar').href = `${fonte(f)}?baixar`;
  $('visor-baixar').download = f.nome;
  $('visor-corpo').replaceChildren(
    video ? el('video', { src: fonte(f), controls: true, playsInline: true, autoplay: true }) : el('img', { src: fonte(f), alt: f.titulo }),
    ...(f.transcricao ? [el('p', {}, f.transcricao)] : []));
  if (video && seg) $('visor-corpo').firstChild.currentTime = seg;
  $('visor').showModal();
}
$('visor').addEventListener('close', () => $('visor-corpo').replaceChildren());
$('visor').addEventListener('click', (e) => { if (e.target === $('visor')) $('visor').close(); });
$('visor-fechar').addEventListener('click', () => $('visor').close());
$('visor-fichar').addEventListener('click', () => { $('visor').close(); novaFicha(aberto); });

const midia = (f, busca) => el('div', { className: 'midia-caixa' }, el('button', { type: 'button', className: 'midia', onclick: () => ver(f) },
  el('span', { className: `midia__capa${f.tipo === 'video' ? ' midia__capa--video' : ''}` },
    f.tipo === 'video' ? desenho(PLAY) : el('img', { src: fonte(f), alt: '', loading: 'lazy' })),
  el('span', { className: 'midia__nome' }, marcar(f.titulo, busca)),
  el('small', {}, `${f.tipo === 'video' ? 'Vídeo' : 'Imagem'}${f.dia ? ` · ${f.dia}` : ''}`)), fichasDe(f.id));
const grade = (fs, busca) => el('div', { className: 'midias' }, fs.map((f) => midia(f, busca)));

// Abre cada tela: a foto do ato com o título em cima, como na entrada da reunião
function cartaz(nome, { faixa, destaque, icone: qual, extra, classe = '' } = {}) {
  return el('header', { className: `cartaz ${classe}` },
    qual && el('span', { className: 'cartaz__icone' }, icone(qual)),
    el('h1', {}, nome),
    faixa && el('p', { className: 'cartaz__faixa' }, el('span', { className: 'pc-faixa' }, faixa)),
    destaque && el('div', { className: 'cartaz__dados' }, destaque.itens.map(([valor, legenda]) => el('p', { className: valor.length > 10 ? 'is-frase' : '' }, el('strong', { className: 'num' }, valor), legenda))),
    destaque && el('p', { className: 'cartaz__nota' }, destaque.nota),
    extra);
}
const faixa = (t) => el('h2', {}, el('span', { className: 'pc-faixa' }, t));

function frente(a) {
  const total = pendencias(a).length;
  const feitas = total - faltam(a);
  const suas = fichas(a.id);
  return el('button', { type: 'button', className: `frente${a.destaque.itens.some(([v]) => v.length > 10) ? ' frente--larga' : ''}`, 'data-vivo': 'frente', 'data-id': a.id, onclick: () => abrir(a.id, true) },
    el('span', { className: 'frente__topo' }, el('span', { className: 'frente__icone' }, icone(a.icone)),
      el('span', { className: 'frente__nome' }, a.nome, el('small', {}, a.situacao)), icone('arrow-right')),
    el('span', { className: 'frente__dado num' }, a.destaque.itens.map(([v, legenda]) => el('span', { className: v.length > 10 ? 'is-frase' : '' }, v, el('small', {}, legenda)))),
    el('span', { className: 'frente__pe' },
      el('span', { className: 'frente__carimbos' }, Object.keys(CARIMBOS).map((c) => [c, suas.filter((f) => f.carimbo === c).length]).filter(([, n]) => n).map(([c, n]) => el('span', { className: `etiqueta etiqueta--${c} num` }, `${CARIMBOS[c]} ${n}`))),
      total > 0 && el('span', { className: 'frente__falta num' }, `${feitas} de ${total} conseguidos`, el('span', { className: 'frente__barra' }, el('span', { style: `width:${(feitas / total) * 100}%` })))));
}

const bento = (...blocos) => el('div', { className: 'bento' }, blocos.flat().filter(Boolean).map((b, i) => { b.style.setProperty('--i', Math.min(i, 9)); return b; }));

function telaGeral() {
  return [bento(
    cartaz(dados.titulo, { faixa: dados.periodo, classe: 'cartaz--capa b-cartaz', extra: el('img', { className: 'cartaz__figura', src: '/pcbr-nacional/img/marx-engels.webp', alt: '' }) }),
    blocoAgora(),
    dados.assuntos.filter((a) => a.destaque).map(frente),
    el('section', { className: 'bloco bloco--alerta b-metade' }, el('h2', {}, icone('ban'), 'O que não pode ir para post'), lista('ul', dados.naoPostar)),
    el('section', { className: 'bloco b-metade' }, el('h2', {}, icone('list-ordered'), 'Sugestão de ordem'), el('ol', { className: 'passos' }, dados.ordem.map((x) => el('li', {}, x)))),
  ), ...dados.documentos.map((d) => el('p', { className: 'resumo' }, 'Pra ler fora daqui: ', el('a', { href: fonte(d), download: d.nome }, 'baixar o resumo em Word')))];
}

const atalho = (nome, n, qual, ir) => el('button', { type: 'button', onclick: ir }, icone(qual), nome, el('b', { className: 'num' }, n));

function telaAssunto(a) {
  const escrito = a.temos.filter(([t]) => /^(Documentado|Escrito|Por escrito|Conta)/.test(t));
  const falado = a.temos.filter((x) => !escrito.includes(x));
  // quem tem mais itens ganha mais largura; sozinho, ocupa a linha
  const bloco = (nome, itens, outros, qual) => itens.length > 0 && el('section', { className: `bloco ${!outros.length ? 'b-inteiro' : itens.length > outros.length ? 'b-maior' : itens.length < outros.length ? 'b-menor' : 'b-metade'}${itens.length > 2 ? ' bloco--colunas' : ''}` },
    el('h2', {}, icone(qual), nome), el('dl', {}, itens.map(([t, d]) => el('div', {}, el('dt', {}, t), el('dd', {}, d)))));
  const audios = a.arquivos.filter((f) => f.tipo === 'audio');
  const vistos = a.arquivos.filter((f) => f.tipo !== 'audio');
  const temAgora = pendencias(a).length > 0;
  return [bento(
    cartaz(a.nome, { faixa: a.situacao, destaque: a.destaque, icone: a.icone, classe: `cartaz--${dados.assuntos.indexOf(a) % 3} ${temAgora ? 'b-cartaz' : 'b-inteiro'}` }),
    temAgora && blocoAgora(a),
    el('div', { className: 'atalhos so-celular', role: 'group', ariaLabel: 'Ir para' },
      atalho('Fichas', fichas(a.id).length, 'archive', () => abrirFolha('controle')),
      vistos.length > 0 && atalho('Prints', vistos.length, 'eye', () => $('prints').scrollIntoView({ behavior: 'smooth' })),
      audios.length > 0 && atalho('Áudios', audios.length, 'headphones', () => $('audios').scrollIntoView({ behavior: 'smooth' }))),
    bloco('Por escrito', escrito, falado, 'file-text'), bloco('Relatos e falas', falado, escrito, 'quote'),
    vistos.length > 0 && el('section', { className: 'b-inteiro', id: 'prints' }, el('div', { className: 'secao' }, faixa('Prints e vídeos')), grade(vistos)),
    audios.length > 0 && listaDeAudios(audios),
  )];
}

function listaDeAudios(audios) {
  const vozes = ['Sindicato', 'Evaldo', 'Grupo'].filter((v) => audios.some((f) => f.quem === v));
  const caixa = el('div', { className: 'audios' });
  const filtros = el('div', { className: 'filtros', role: 'group', ariaLabel: 'Quem fala' });
  const mostrar = (voz) => {
    const visiveis = audios.filter((f) => !voz || f.quem === voz);
    caixa.replaceChildren(...visiveis.map((f) => audio(f)));
    [...filtros.children].forEach((b) => { b.ariaPressed = String((b.dataset.voz || '') === voz); });
    atualizarSom();
  };
  const opcao = (voz, nome, n) => el('button', { type: 'button', 'data-voz': voz, onclick: () => { mostrar(voz); if (estreita()) $('audios').scrollIntoView(); } }, `${nome} (${n})`);
  filtros.append(opcao('', 'Todos', audios.length), ...vozes.map((v) => opcao(v, v, audios.filter((f) => f.quem === v).length)));
  mostrar('');
  return el('section', { className: 'b-inteiro', id: 'audios' },
    el('div', { className: 'secao secao--audios' }, faixa('Áudios'), vozes.length > 1 && filtros),
    el('p', { className: 'pc-muted aviso' }, 'A transcrição é automática e pode ter erro. Ouça antes de citar.'), caixa);
}

// link vira link; o endereço comprido vira só o nome do site
const comLinks = (texto) => texto.split(/(https?:\/\/\S+)/).map((p) => (/^https?:\/\//.test(p) && URL.canParse(p)
  ? el('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, `Abrir link (${new URL(p).hostname.replace('www.', '')})`) : p));

function mensagem(m, busca, seguida) {
  const f = m.arquivo && todos().find((x) => x.id === m.arquivo);
  return el('div', { className: `msg${/^Evaldo/.test(m.autor || '') ? ' msg--evaldo' : ''}${seguida ? ' msg--seguida' : ''}` },
    !seguida && el('p', { className: 'msg__autor' }, m.autor || 'Aviso do grupo'),
    m.texto && el('p', { className: 'msg__texto' }, busca ? marcar(m.texto, busca) : comLinks(m.texto)),
    f && (f.tipo === 'audio' ? audio(f) : midia(f)),
    el('span', { className: 'msg__hora num' }, busca ? `${m.dia} ${m.hora}` : m.hora));
}
function telaConversa() {
  const dias = [...new Set(dados.conversa.map((m) => m.dia))];
  const partes = dias.map((dia) => {
    const secao = el('section', { className: 'dia' }, el('h2', {}, dia));
    let avisos = [];
    let anterior = null;
    const fecharAvisos = () => {
      if (avisos.length) secao.append(el('details', { className: 'avisos' }, el('summary', {}, avisos.length === 1 ? '1 aviso do grupo' : `${avisos.length} avisos do grupo`), avisos.map((m) => el('p', {}, `${m.hora} ${m.texto}`))));
      avisos = [];
    };
    for (const m of dados.conversa.filter((x) => x.dia === dia)) {
      if (!m.autor) { avisos.push(m); anterior = null; continue; }
      fecharAvisos();
      secao.append(mensagem(m, '', m.autor === anterior));
      anterior = m.autor;
    }
    fecharAvisos();
    return secao;
  });
  return [
    el('div', { className: 'conversa' },
      el('div', { className: 'conversa__lado' },
        cartaz('Conversa completa', { icone: 'message-square', faixa: `${dados.conversa.length} mensagens`, classe: 'cartaz--1' }),
        el('div', { className: 'filtros filtros--dias', role: 'group', ariaLabel: 'Ir para o dia' }, dias.map((d, i) => el('button', { type: 'button', onclick: () => partes[i].scrollIntoView({ behavior: 'smooth' }) }, d)))),
      el('div', { className: 'conversa__corpo' }, partes)),
  ];
}

$('busca').addEventListener('input', () => {
  const busca = $('busca').value.trim();
  if (!busca) return abrir(atual);
  const q = simples(busca);
  const achados = todos().filter((f) => simples(`${f.titulo} ${f.transcricao || ''}`).includes(q));
  const audios = achados.filter((f) => f.tipo === 'audio');
  const vistos = achados.filter((f) => f.tipo !== 'audio');
  const msgs = dados.conversa.filter((m) => m.texto && simples(m.texto).includes(q));
  const parte = (nome, itens, corpo) => (itens.length ? [el('h2', { className: 'secao' }, `${nome} (${itens.length})`), corpo()] : []);
  desenharAssuntos();
  $('miolo').replaceChildren(
    titulo('Busca'),
    ...(achados.length + msgs.length ? [] : [el('p', {}, `Nada com “${busca}”. Tente outra palavra.`)]),
    ...parte('Áudios', audios, () => el('div', { className: 'audios' }, audios.map((f) => audio(f, busca)))),
    ...parte('Prints e vídeos', vistos, () => grade(vistos, busca)),
    ...parte('Conversa', msgs, () => el('div', { className: 'dia' }, msgs.map((m) => mensagem(m, busca)))),
  );
  atualizarSom();
  $('miolo').scrollTop = 0;
});

document.querySelectorAll('i[data-icon]').forEach((i) => i.replaceWith(icone(i.dataset.icon)));
carregar().catch(() => mostrarPorta('Sem conexão. Tente de novo.'));

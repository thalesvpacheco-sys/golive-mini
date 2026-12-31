// Docs e infos do PCBR: senha, arquivos com transcrição e a coluna de controle.
// O conteúdo vem do servidor depois da senha. O controle (andamento, lista e
// anotações) fica no localStorage: só neste navegador.
import { hydrateIcons, icon } from '../js/icons.js';

const API = '/pcbr-nacional/api/docs';
const KEY = 'pcbr-docs-controle';
const ANDAMENTO = ['A começar', 'Em andamento', 'Esperando alguém', 'Pronto'];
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
const comIcone = (nome) => { const t = document.createElement('template'); t.innerHTML = icon(nome); return t.content; };
const simples = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let dados;
let atual = 'geral';
let controle = {};
try { controle = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* sem armazenamento */ }

/* ---------- Senha ---------- */
function mostrarPorta(erro = '') {
  dados = null;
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

/* ---------- Controle ---------- */
const doAssunto = (id) => (controle[id] ||= { andamento: ANDAMENTO[0], feitas: [], novas: [], notas: '' });
const pendencias = (a) => [...a.falta, ...doAssunto(a.id).novas];
const faltam = (a) => pendencias(a).filter((p) => !doAssunto(a.id).feitas.includes(p)).length;
function salvar() {
  try {
    localStorage.setItem(KEY, JSON.stringify(controle));
    return true;
  } catch {
    $('aviso-salvo').textContent = 'Este navegador não deixou salvar. Copie o controle antes de fechar.';
    return false;
  }
}

function desenharControle() {
  const a = dados.assuntos.find((x) => x.id === atual);
  const alvo = $('controle');
  const nota = el('p', { className: 'controle__nota', id: 'aviso-salvo' }, 'Fica salvo só neste aparelho. Pra mandar pra alguém, copie.');
  const copiar = el('button', { type: 'button', className: 'pc-btn pc-btn--secondary', onclick: copiarControle }, comIcone('copy'), 'Copiar controle');
  if (!a) {
    alvo.replaceChildren(
      el('h2', {}, 'Controle geral'),
      el('div', {}, el('h3', {}, el('label', { htmlFor: 'notas' }, 'Anotações')), campoNotas('geral')),
      copiar, nota,
    );
    return;
  }
  const c = doAssunto(a.id);
  const itens = pendencias(a).map((p) => el('div', { className: 'pendencia' },
    el('label', {},
      el('input', {
        type: 'checkbox', checked: c.feitas.includes(p),
        onchange: (e) => {
          c.feitas = c.feitas.filter((x) => x !== p);
          if (e.target.checked) c.feitas.push(p);
          salvar(); desenharAssuntos();
        },
      }), el('span', {}, p)),
    c.novas.includes(p) && el('button', {
      type: 'button', className: 'pc-btn pc-btn--ghost pc-btn--icon', ariaLabel: `Apagar: ${p}`,
      onclick: () => { c.novas = c.novas.filter((x) => x !== p); c.feitas = c.feitas.filter((x) => x !== p); salvar(); desenharAssuntos(); desenharControle(); },
    }, comIcone('x'))));
  const nova = el('input', { className: 'pc-input', ariaLabel: 'Nova pendência', placeholder: 'Nova pendência', maxLength: 200 });
  alvo.replaceChildren(
    el('h2', {}, 'Controle'),
    el('div', {}, el('h3', {}, el('label', { htmlFor: 'andamento' }, 'Andamento')),
      el('select', { id: 'andamento', onchange: (e) => { c.andamento = e.target.value; salvar(); desenharAssuntos(); } },
        ANDAMENTO.map((x) => el('option', { selected: x === c.andamento }, x)))),
    el('div', {}, el('h3', {}, 'Falta conseguir'), itens,
      el('form', {
        className: 'nova',
        onsubmit: (e) => {
          e.preventDefault();
          const texto = nova.value.trim();
          if (!texto || pendencias(a).includes(texto)) return;
          c.novas.push(texto); salvar(); desenharAssuntos(); desenharControle();
          $('controle').querySelector('.nova input').focus();
        },
      }, nova, el('button', { className: 'pc-btn pc-btn--secondary' }, 'Incluir'))),
    el('div', {}, el('h3', {}, el('label', { htmlFor: 'notas' }, 'Anotações')), campoNotas(a.id)),
    copiar, nota,
  );
}
const campoNotas = (id) => el('textarea', { id: 'notas', value: doAssunto(id).notas, oninput: (e) => { doAssunto(id).notas = e.target.value; salvar(); } });

async function copiarControle(e) {
  const botao = e.currentTarget;
  const texto = [`${dados.titulo}: controle em ${new Date().toLocaleDateString('pt-BR')}`,
    ...dados.assuntos.map((a) => {
      const c = doAssunto(a.id);
      return [`\n${a.nome}: ${c.andamento}`, ...pendencias(a).map((p) => `${c.feitas.includes(p) ? '[x]' : '[ ]'} ${p}`), c.notas.trim() && `Anotações: ${c.notas.trim()}`].filter(Boolean).join('\n');
    }), doAssunto('geral').notas.trim() && `\nAnotações gerais: ${doAssunto('geral').notas.trim()}`].filter(Boolean).join('\n');
  try {
    await navigator.clipboard.writeText(texto);
    botao.lastChild.textContent = 'Copiado';
  } catch {
    botao.lastChild.textContent = 'Não deu pra copiar';
  }
  setTimeout(() => { botao.lastChild.textContent = 'Copiar controle'; }, 2000);
}

/* ---------- Assuntos ---------- */
function desenharAssuntos() {
  const item = (id, nome, detalhe) => el('button', {
    type: 'button', className: 'assunto', 'aria-current': id === atual && !$('busca').value ? 'page' : undefined,
    onclick: () => { $('busca').value = ''; abrir(id, true); },
  }, nome, el('small', {}, detalhe));
  $('assuntos').replaceChildren(
    item('geral', 'Visão geral', 'O que usar e o que falta'),
    ...dados.assuntos.map((a) => {
      const n = faltam(a);
      return item(a.id, a.nome, [doAssunto(a.id).andamento, n && `${n === 1 ? 'falta' : 'faltam'} ${n}`].filter(Boolean).join(' · '));
    }),
    item('conversa', 'Conversa completa', `${dados.conversa.length} mensagens`),
  );
}

function abrir(id, focar) {
  atual = ['geral', 'conversa', ...dados.assuntos.map((a) => a.id)].includes(id) ? id : 'geral';
  history.replaceState(null, '', atual === 'geral' ? location.pathname : `#${atual}`);
  desenharAssuntos();
  desenharControle();
  const a = dados.assuntos.find((x) => x.id === atual);
  $('miolo').replaceChildren(...(a ? telaAssunto(a) : atual === 'conversa' ? telaConversa() : telaGeral()));
  $('miolo').scrollTop = 0;
  if (!focar) return;
  $('miolo').focus({ preventScroll: true });
  $('assuntos').querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  if (matchMedia('(max-width: 1099px)').matches) $('miolo').scrollIntoView();
}

/* ---------- Miolo ---------- */
const lista = (tag, itens) => el(tag, { className: 'lista' }, itens.map((x) => el('li', {}, x)));
const titulo = (t) => el('h1', { className: 'pc-h1' }, t);
const tamanho = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.ceil(n / 1000)} KB`);

function marcar(texto, busca) {
  const i = busca ? texto.toLowerCase().indexOf(busca.toLowerCase()) : -1;
  return i < 0 ? [texto] : [texto.slice(0, i), el('mark', {}, texto.slice(i, i + busca.length)), texto.slice(i + busca.length)];
}

function arquivo(f, busca) {
  const src = `${API}/arquivo/${f.id}`;
  const fala = f.transcricao && el('p', { className: 'arquivo__fala' }, marcar(f.transcricao, busca));
  return el('article', { className: 'arquivo' },
    el('div', { className: 'arquivo__topo' },
      el('h3', { className: 'arquivo__nome' }, marcar(f.titulo, busca)),
      el('a', { href: `${src}?baixar`, download: f.nome, ariaLabel: `Baixar ${f.titulo}` }, 'Baixar')),
    el('p', { className: 'arquivo__info' }, [f.dia, tamanho(f.tamanho)].filter(Boolean).join(' · ')),
    f.tipo === 'audio' && el('audio', { controls: true, preload: 'none', src }),
    f.tipo === 'video' && el('video', { controls: true, preload: 'none', playsInline: true, src }),
    f.tipo === 'imagem' && el('a', { href: src, target: '_blank', rel: 'noopener' }, el('img', { loading: 'lazy', alt: f.titulo, src })),
    fala && (busca || f.transcricao.length < 420 ? fala : el('details', {}, el('summary', {}, 'Ler a transcrição'), fala)));
}

function telaGeral() {
  return [
    titulo('Visão geral'),
    el('table', { className: 'quadro' },
      el('thead', {}, el('tr', {}, ['Assunto', 'Situação', 'Andamento', 'Falta'].map((t) => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, dados.assuntos.map((a) => el('tr', {},
        el('td', {}, el('button', { type: 'button', onclick: () => abrir(a.id, true) }, a.nome)),
        el('td', { 'data-nome': 'Situação' }, a.situacao),
        el('td', { 'data-nome': 'Andamento' }, doAssunto(a.id).andamento),
        el('td', { 'data-nome': 'Falta', className: 'num' }, String(faltam(a))))))),
    el('h2', {}, 'O que não pode ir para post'), lista('ul', dados.naoPostar),
    el('h2', {}, 'Sugestão de ordem'), lista('ol', dados.ordem),
    el('h2', {}, 'Resumo para baixar'), ...dados.documentos.map((d) => arquivo(d)),
  ];
}

function telaAssunto(a) {
  return [
    titulo(a.nome),
    el('p', { className: 'situacao' }, el('span', { className: 'pc-faixa' }, a.situacao)),
    a.temos.length > 0 && el('dl', { className: 'temos' }, a.temos.map(([t, d]) => el('div', {}, el('dt', {}, t), el('dd', {}, d)))),
    el('h2', {}, 'Áudios, vídeos e prints'),
    el('p', { className: 'pc-muted' }, 'A transcrição é automática e pode ter erro. Ouça antes de citar.'),
    ...a.arquivos.map((f) => arquivo(f)),
  ].filter(Boolean);
}

const todos = () => dados.assuntos.flatMap((a) => a.arquivos);
function mensagem(m, busca) {
  const f = m.arquivo && todos().find((x) => x.id === m.arquivo);
  return el('div', { className: `msg${m.autor ? '' : ' msg--sistema'}` },
    el('span', { className: 'msg__hora num' }, busca ? `${m.dia} ${m.hora}` : m.hora),
    el('div', {}, m.autor && el('span', { className: 'msg__autor' }, m.autor), m.texto && el('p', {}, marcar(m.texto, busca)), f && !busca && arquivo(f)));
}
function telaConversa() {
  let dia;
  return [titulo('Conversa completa'), ...dados.conversa.flatMap((m) => {
    const novo = m.dia !== dia && el('p', { className: 'dia' }, m.dia);
    dia = m.dia;
    return novo ? [novo, mensagem(m)] : [mensagem(m)];
  })];
}

$('busca').addEventListener('input', () => {
  const busca = $('busca').value.trim();
  if (!busca) return abrir(atual);
  const q = simples(busca);
  const arquivos = todos().filter((f) => simples(`${f.titulo} ${f.transcricao || ''}`).includes(q));
  const msgs = dados.conversa.filter((m) => m.texto && simples(m.texto).includes(q));
  desenharAssuntos();
  $('miolo').replaceChildren(
    titulo('Busca'),
    ...(arquivos.length + msgs.length ? [] : [el('p', {}, `Nada com “${busca}”. Tente outra palavra.`)]),
    ...(arquivos.length ? [el('h2', {}, `Arquivos (${arquivos.length})`), ...arquivos.map((f) => arquivo(f, busca))] : []),
    ...(msgs.length ? [el('h2', {}, `Conversa (${msgs.length})`), ...msgs.map((m) => mensagem(m, busca))] : []),
  );
  $('miolo').scrollTop = 0;
});

hydrateIcons();
carregar().catch(() => mostrarPorta('Sem conexão. Tente de novo.'));

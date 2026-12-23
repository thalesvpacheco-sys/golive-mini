// Tema visual (grafite / claro / preto) — troca o [data-theme] no <html>, que
// é o que os tokens de cor em css/tokens.css (:root[data-theme="..."]) escutam.
// Sem atributo = grafite (o :root puro, sem override).
//
// A chave "purple" é histórica (o tema padrão já foi roxo): mantida porque é
// o que está salvo no localStorage de quem já usa o app.
//
// O tema salvo já é aplicado por um script inline no <head> do index.html
// (antes de qualquer CSS pintar, pra não ter "flash" do grafite pro tema
// salvo). Este módulo só cuida da troca em tempo real, pelo Mais → Tema.

const STORAGE_KEY = 'golive-theme';
const VALID = ['purple', 'white', 'black'];

export const THEME_NAMES = {
  purple: ['grafite', 'graphite'],
  white: ['claro', 'light'],
  black: ['preto', 'black'],
};

export function getTheme() {
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) { /* modo privado */ }
  return VALID.includes(saved) ? saved : 'purple';
}

// barra do navegador no celular com a mesma cor do fundo da tela
export function syncThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const bg = getComputedStyle(document.body).backgroundColor;
  if (bg) meta.content = bg;
}

export function setTheme(theme) {
  if (!VALID.includes(theme)) return;
  if (theme === 'purple') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(STORAGE_KEY, theme); } catch (e) { /* modo privado */ }
  syncThemeColor();
}

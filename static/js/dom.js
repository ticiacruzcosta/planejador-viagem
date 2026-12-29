/* Utilitários seguros de DOM, formatação monetária e constantes de interface.
 *
 * Segurança: textos vindos da IA nunca são interpretados como HTML.
 * Todos os nós são criados via document.createElement e preenchidos com
 * textContent, bloqueando injeção de scripts na origem.
 */

export const ROTULOS_PERIODO = { manha: "Manhã", tarde: "Tarde", noite: "Noite" };

export const ROTULOS_CATEGORIA = {
  hospedagem: "Hospedagem",
  passeio: "Passeios",
  refeicao: "Refeições",
  transporte: "Transporte",
};

export const ROTULO_SELO = {
  passeio: "Passeio",
  refeicao: "Refeição",
  transporte: "Transporte",
};

export const NOMES_CAMPOS = {
  destino: "Destino",
  dias: "Dias",
  viajantes: "Viajantes",
  orcamento_brl: "Orçamento",
  epoca: "Época",
  interesses: "Interesses",
  ritmo: "Ritmo",
  observacoes: "Observações",
  formulario: "Formulário",
};

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const brl = (valor) => moeda.format(Number(valor) || 0);

/* Atalho seguro para criar elementos com texto puro */
export function el(tag, opcoes = {}, filhos = []) {
  const elemento = document.createElement(tag);
  if (opcoes.classe) elemento.className = opcoes.classe;
  if (opcoes.texto !== undefined) elemento.textContent = String(opcoes.texto);
  for (const [nome, valor] of Object.entries(opcoes.attrs || {})) {
    elemento.setAttribute(nome, valor);
  }
  for (const filho of filhos) {
    if (filho) elemento.append(filho);
  }
  return elemento;
}

let timerToast = null;

export function mostrarToast(mensagem) {
  const toastEl = document.getElementById("toast");
  if (!toastEl) return;
  if (timerToast) clearTimeout(timerToast);
  toastEl.textContent = mensagem;
  toastEl.hidden = false;
  timerToast = setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

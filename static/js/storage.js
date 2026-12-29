/* Persistência versionada no navegador (estado v2, migração de v1, histórico e tema). */

import { estado, resetarInteracoes } from "./state.js";

const VERSAO_ESTADO = 2;
const CHAVE_STORAGE = "voyage_ia_estado_v2";
const CHAVE_LEGADA_V1 = "voyage_ia_ultimo_roteiro_v1";
const CHAVE_HISTORICO = "voyage_ia_historico_v1";
const MAX_HISTORICO = 4;

const VERSAO_TEMA = 1;
const CHAVE_TEMA = "voyage_ia_tema_v1";
const CHAVE_TEMA_LEGADA = "voyage_ia_tema";

export function pacoteEhValido(pacote) {
  return Boolean(
    pacote &&
    pacote.pedido &&
    typeof pacote.pedido.destino === "string" &&
    pacote.dados &&
    pacote.dados.roteiro &&
    Array.isArray(pacote.dados.roteiro.dias) &&
    pacote.dados.orcamento &&
    pacote.dados.orcamento.por_categoria
  );
}

export function normalizarPacoteParaV2(brutoObj) {
  if (!pacoteEhValido(brutoObj)) return null;
  const dados = {
    ...brutoObj.dados,
    avisos: Array.isArray(brutoObj.dados.avisos) ? brutoObj.dados.avisos : [],
    checklist_bagagem: Array.isArray(brutoObj.dados.checklist_bagagem)
      ? brutoObj.dados.checklist_bagagem
      : [],
  };
  return {
    versao: VERSAO_ESTADO,
    salvoEm: typeof brutoObj.salvoEm === "number" ? brutoObj.salvoEm : Date.now(),
    pedido: brutoObj.pedido,
    dados,
    atividadesExcluidas: Array.isArray(brutoObj.atividadesExcluidas) ? brutoObj.atividadesExcluidas : [],
    bagagemMarcada: Array.isArray(brutoObj.bagagemMarcada) ? brutoObj.bagagemMarcada : [],
    bagagemExtra: Array.isArray(brutoObj.bagagemExtra)
      ? brutoObj.bagagemExtra.filter((x) => typeof x === "string" && x.trim().length > 0).slice(0, 20)
      : [],
  };
}

export function assinaturaHistorico(pedido) {
  return `${String(pedido.destino || "").toLowerCase().trim()}|${pedido.dias}|${Math.round(Number(pedido.orcamento_brl) || 0)}`;
}

export function lerHistoricoSalvo() {
  try {
    const bruto = localStorage.getItem(CHAVE_HISTORICO);
    if (!bruto) return [];
    const lista = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [];
    return lista.map(normalizarPacoteParaV2).filter(Boolean).slice(0, MAX_HISTORICO);
  } catch {
    return [];
  }
}

export function salvarNoNavegador(aoAtualizar) {
  if (!estado.ultimoRoteiro) return;
  const registro = {
    versao: VERSAO_ESTADO,
    salvoEm: Date.now(),
    pedido: estado.ultimoRoteiro.pedido,
    dados: estado.ultimoRoteiro.dados,
    atividadesExcluidas: Array.from(estado.atividadesExcluidas),
    bagagemMarcada: Array.from(estado.bagagemMarcada),
    bagagemExtra: [...estado.bagagemExtra],
  };
  try {
    localStorage.setItem(CHAVE_STORAGE, JSON.stringify(registro));
    const chave = assinaturaHistorico(registro.pedido);
    const anteriores = lerHistoricoSalvo().filter((x) => assinaturaHistorico(x.pedido) !== chave);
    const novoHistorico = [registro, ...anteriores].slice(0, MAX_HISTORICO);
    localStorage.setItem(CHAVE_HISTORICO, JSON.stringify(novoHistorico));
  } catch {
    /* modo privado ou cota esgotada */
  }
  if (aoAtualizar) aoAtualizar();
}

export function limparDoNavegador(aoAtualizar) {
  estado.ultimoRoteiro = null;
  resetarInteracoes();
  try {
    localStorage.removeItem(CHAVE_STORAGE);
    localStorage.removeItem(CHAVE_LEGADA_V1);
  } catch {
    /* ignora */
  }
  if (aoAtualizar) aoAtualizar();
}

export function lerEstadoSalvo() {
  const atual = localStorage.getItem(CHAVE_STORAGE);
  if (atual) {
    return normalizarPacoteParaV2(JSON.parse(atual));
  }
  const legado = localStorage.getItem(CHAVE_LEGADA_V1);
  if (legado) {
    const migrado = normalizarPacoteParaV2(JSON.parse(legado));
    localStorage.removeItem(CHAVE_LEGADA_V1);
    return migrado;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Tema Claro / Escuro com migração de chave legada                     */
/* ------------------------------------------------------------------ */
function temaEscuroAtivo() {
  const salvo = document.documentElement.getAttribute("data-tema");
  if (salvo === "dark") return true;
  if (salvo === "light") return false;
  return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
}

function salvarPreferenciaTema(tema) {
  try {
    localStorage.setItem(CHAVE_TEMA, JSON.stringify({ versao: VERSAO_TEMA, tema }));
    localStorage.removeItem(CHAVE_TEMA_LEGADA);
  } catch {
    /* modo privado ou armazenamento bloqueado */
  }
}

function lerPreferenciaTema() {
  try {
    const bruto = localStorage.getItem(CHAVE_TEMA);
    if (bruto) {
      const obj = JSON.parse(bruto);
      if (obj && obj.versao === VERSAO_TEMA && (obj.tema === "dark" || obj.tema === "light")) {
        return obj.tema;
      }
    }
    const legado = localStorage.getItem(CHAVE_TEMA_LEGADA);
    if (legado === "dark" || legado === "light") {
      salvarPreferenciaTema(legado);
      return legado;
    }
  } catch {
    /* ignora dados inválidos */
  }
  return null;
}

export function configurarTema(toggleTema) {
  const aplicarTema = (tema) => {
    if (tema === "dark" || tema === "light") {
      document.documentElement.setAttribute("data-tema", tema);
    }
    if (toggleTema) {
      toggleTema.setAttribute("aria-checked", String(temaEscuroAtivo()));
    }
  };

  aplicarTema(lerPreferenciaTema());

  if (toggleTema) {
    toggleTema.addEventListener("click", () => {
      const novoTema = temaEscuroAtivo() ? "light" : "dark";
      aplicarTema(novoTema);
      salvarPreferenciaTema(novoTema);
    });
  }

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (!document.documentElement.hasAttribute("data-tema") && toggleTema) {
        toggleTema.setAttribute("aria-checked", String(temaEscuroAtivo()));
      }
    });
  }
}

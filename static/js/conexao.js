/* Modo offline: detecta queda e retorno da internet e mostra uma faixa fixa
 * com mensagem clara e uma ação ("Verificar conexão"). Nunca usa alert().
 */

import { verificarSaude } from "./api.js";
import { el } from "./dom.js";

const TEMPO_OCULTAR_RECONECTADO_MS = 5_000;
const TEMPO_LIMITE_VERIFICACAO_MS = 6_000;

const ouvintes = new Set();
let faixa = null;
let tituloEl = null;
let textoEl = null;
let botaoEl = null;
let timerOcultar = null;
let obterTemRoteiro = () => false;
let estadoAtual = "online"; // "online" | "offline" | "reconectado"

export function estaOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Registra uma função chamada com `true` (ficou online) ou `false` (ficou offline). */
export function aoMudarConexao(funcao) {
  ouvintes.add(funcao);
  return () => ouvintes.delete(funcao);
}

function notificar(online) {
  for (const funcao of ouvintes) {
    try {
      funcao(online);
    } catch {
      /* um ouvinte com erro não deve impedir os demais */
    }
  }
}

function criarFaixa() {
  tituloEl = el("p", { classe: "faixa-conexao-titulo" });
  textoEl = el("p", { classe: "faixa-conexao-texto" });
  botaoEl = el("button", { classe: "btn btn-pequeno faixa-conexao-botao", attrs: { type: "button" } });
  botaoEl.addEventListener("click", aoClicarBotao);

  faixa = el(
    "div",
    {
      classe: "faixa-conexao",
      attrs: { id: "faixa-conexao", role: "status", "aria-live": "polite", hidden: "" },
    },
    [
      el("span", { classe: "faixa-conexao-icone", attrs: { "aria-hidden": "true" } }),
      el("div", { classe: "faixa-conexao-conteudo" }, [tituloEl, textoEl]),
      botaoEl,
    ]
  );
  document.body.prepend(faixa);
}

function textoOffline() {
  return obterTemRoteiro()
    ? "Seu roteiro atual continua disponível para consulta, mas gerar um roteiro novo precisa de internet. Verifique o Wi-Fi ou os dados móveis."
    : "Para gerar roteiros é preciso estar conectado. Verifique o Wi-Fi ou os dados móveis — avisaremos aqui quando a conexão voltar.";
}

function mostrarOffline(texto = textoOffline()) {
  clearTimeout(timerOcultar);
  estadoAtual = "offline";
  faixa.dataset.estado = "offline";
  tituloEl.textContent = "Você está sem internet";
  textoEl.textContent = texto;
  botaoEl.textContent = "Verificar conexão";
  botaoEl.disabled = false;
  faixa.hidden = false;
  document.body.classList.add("sem-conexao");
}

function mostrarReconectado() {
  clearTimeout(timerOcultar);
  estadoAtual = "reconectado";
  faixa.dataset.estado = "reconectado";
  tituloEl.textContent = "Conexão restabelecida";
  textoEl.textContent = "Tudo certo! Você já pode gerar roteiros e abrir exemplos novamente.";
  botaoEl.textContent = "Fechar";
  botaoEl.disabled = false;
  faixa.hidden = false;
  document.body.classList.remove("sem-conexao");
  timerOcultar = setTimeout(ocultarFaixa, TEMPO_OCULTAR_RECONECTADO_MS);
}

function ocultarFaixa() {
  clearTimeout(timerOcultar);
  estadoAtual = "online";
  faixa.hidden = true;
}

async function aoClicarBotao() {
  if (estadoAtual !== "offline") {
    ocultarFaixa();
    return;
  }

  botaoEl.disabled = true;
  botaoEl.textContent = "Verificando...";
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_VERIFICACAO_MS);
  try {
    const resposta = await verificarSaude(controle.signal);
    if (!resposta.ok) throw new Error("servidor indisponível");
    mostrarReconectado();
    notificar(true);
  } catch {
    mostrarOffline(
      "Ainda sem conexão. Confira se o modo avião está desligado e se o Wi-Fi ou os dados móveis estão ativos, depois toque em “Verificar conexão” de novo."
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Liga a detecção de conexão.
 * @param {{ temRoteiroSalvo?: () => boolean }} opcoes
 */
export function configurarAvisoConexao({ temRoteiroSalvo } = {}) {
  if (typeof temRoteiroSalvo === "function") obterTemRoteiro = temRoteiroSalvo;
  criarFaixa();

  window.addEventListener("offline", () => {
    mostrarOffline();
    notificar(false);
  });
  window.addEventListener("online", () => {
    mostrarReconectado();
    notificar(true);
  });

  if (estaOffline()) mostrarOffline();
}

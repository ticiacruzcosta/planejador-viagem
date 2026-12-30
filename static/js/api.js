/* Comunicação HTTP com a API FastAPI, despertar do Render gratuito,
 * chave de idempotência e tradução detalhada de erros.
 */

import { NOMES_CAMPOS } from "./dom.js";

export const TEMPO_LIMITE_MS = 120_000;
export const TEMPO_LIMITE_EXEMPLO_MS = 15_000;
const LIMIAR_ACORDAR_SERVIDOR_MS = 3_500;
const TEMPO_MAXIMO_ACORDAR_MS = 65_000;
const TIMEOUT_PING_SAUDE_MS = 20_000;
const INTERVALO_TENTATIVA_ACORDAR_MS = 3_000;
export const LIMIAR_IA_LENTA_MS = 14_000;
export const JANELA_SERVIDOR_ACORDADO_MS = 10 * 60_000;

export const MSG_ACORDANDO_SERVIDOR = "Acordando o servidor, pode levar até 1 minuto";

export function normalizarChaveExemplo(texto) {
  const limpo = String(texto || "lisboa").toLowerCase();
  if (limpo.includes("chapada")) return "chapada";
  if (limpo.includes("gramado") || limpo.includes("canela")) return "gramado";
  return "lisboa";
}

export function gerarChaveIdempotencia(pedido) {
  const janelaMinuto = Math.floor(Date.now() / 60_000);
  const texto = `${janelaMinuto}:${JSON.stringify(pedido)}`;
  let hash = 2166136261;
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `idem-${janelaMinuto}-${(hash >>> 0).toString(16)}`;
}

class ErroRequisicao extends Error {
  constructor(tipo, mensagem, opcoes = {}) {
    super(mensagem);
    this.name = "ErroRequisicao";
    this.tipo = tipo;
    this.titulo = opcoes.titulo || "";
    this.itens = Array.isArray(opcoes.itens) ? opcoes.itens : [];
    this.podeTentarDeNovo = opcoes.podeTentarDeNovo !== false;
    this.retryAfterS = opcoes.retryAfterS || 0;
  }
}

function navegarEstaOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

const MSG_OFFLINE =
  "Você está sem internet. Verifique o Wi-Fi ou os dados móveis e toque em “Tentar de novo” quando a conexão voltar. Roteiros já abertos continuam disponíveis nesta página.";

export function criarErroOffline(mensagem = MSG_OFFLINE) {
  return new ErroRequisicao("offline", mensagem, { titulo: "Sem conexão com a internet" });
}

export async function verificarSaude(signal) {
  return fetch("/api/saude", {
    method: "GET",
    cache: "no-store",
    signal,
  });
}

export async function buscarExemplo(chave, signal) {
  return fetch(`/api/exemplo?destino=${encodeURIComponent(chave)}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });
}

export async function solicitarRoteiro(pedido, signal, chaveIdempotencia) {
  return fetch("/api/roteiro", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": chaveIdempotencia || gerarChaveIdempotencia(pedido),
    },
    body: JSON.stringify(pedido),
    signal,
  });
}

function aguardarMs(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Operação cancelada", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", aoAbortar);
      resolve();
    }, ms);
    const aoAbortar = () => {
      clearTimeout(timer);
      reject(new DOMException("Operação cancelada", "AbortError"));
    };
    signal?.addEventListener("abort", aoAbortar, { once: true });
  });
}

/**
 * Verifica se o servidor está acordado (/api/saude).
 * Se demorar além de LIMIAR_ACORDAR_SERVIDOR_MS ou receber falha transitória
 * típica do Render gratuito em cold start, ativa o callback `aoAcordar`,
 * reporta progresso continuamente e tenta de novo automaticamente até acordar
 * ou esgotar TEMPO_MAXIMO_ACORDAR_MS.
 */
export async function garantirServidorAcordado({
  aoAcordar,
  aoProgresso,
  signal,
  tempos = {},
} = {}) {
  if (navegarEstaOffline()) {
    throw criarErroOffline();
  }

  const limiarAcordarMs = tempos.limiarAcordarMs ?? LIMIAR_ACORDAR_SERVIDOR_MS;
  const tempoMaximoMs = tempos.tempoMaximoMs ?? TEMPO_MAXIMO_ACORDAR_MS;
  const timeoutPingMs = tempos.timeoutPingMs ?? TIMEOUT_PING_SAUDE_MS;
  const intervaloRetryMs = tempos.intervaloRetryMs ?? INTERVALO_TENTATIVA_ACORDAR_MS;

  const inicio = Date.now();
  let emDespertar = false;
  let tentativa = 0;
  let timerLimiar = null;
  let timerProgresso = null;

  const emitirProgresso = () => {
    if (!emDespertar || typeof aoProgresso !== "function") return;
    const decorridoMs = Date.now() - inicio;
    const segundos = Math.min(60, Math.max(1, Math.floor(decorridoMs / 1000)));
    const porcentagem = Math.min(95, Math.max(8, Math.round((decorridoMs / 60_000) * 95)));
    aoProgresso({ porcentagem, segundos, tentativa });
  };

  const ativarModoDespertar = () => {
    if (emDespertar) return;
    emDespertar = true;
    if (typeof aoAcordar === "function") aoAcordar();
    emitirProgresso();
    timerProgresso = setInterval(emitirProgresso, 500);
  };

  timerLimiar = setTimeout(ativarModoDespertar, limiarAcordarMs);

  try {
    while (true) {
      if (signal?.aborted) {
        throw new DOMException("Operação cancelada", "AbortError");
      }
      if (navegarEstaOffline()) {
        throw criarErroOffline(
          "A conexão com a internet caiu enquanto aguardávamos o servidor. Verifique o Wi-Fi ou os dados móveis e toque em “Tentar de novo” quando a conexão voltar."
        );
      }

      tentativa += 1;
      const restanteMs = tempoMaximoMs - (Date.now() - inicio);
      if (restanteMs <= 0) {
        throw new ErroRequisicao(
          "servidor_dormindo_timeout",
          "O servidor demorou mais de 1 minuto para acordar. Toque em “Tentar de novo” para tentar outra vez.",
          { titulo: "Servidor demorou para responder" }
        );
      }

      const controlePing = new AbortController();
      const timeoutAtual = Math.min(timeoutPingMs, Math.max(2_000, restanteMs));
      const timerPing = setTimeout(() => controlePing.abort(), timeoutAtual);
      const aoAbortarExterno = () => controlePing.abort();
      signal?.addEventListener("abort", aoAbortarExterno, { once: true });

      let deveTentarNovamente = false;
      try {
        const resposta = await verificarSaude(controlePing.signal);
        if (resposta.ok) {
          if (emDespertar && typeof aoProgresso === "function") {
            aoProgresso({ porcentagem: 100, segundos: Math.floor((Date.now() - inicio) / 1000), tentativa });
          }
          return { acordou: emDespertar, tentativas: tentativa };
        }
        if ([502, 503, 504].includes(resposta.status)) {
          deveTentarNovamente = true;
        } else {
          throw new ErroRequisicao(
            "servidor_indisponivel",
            "O servidor retornou um erro inesperado ao iniciar. Aguarde alguns instantes e tente de novo.",
            { titulo: "Servidor indisponível" }
          );
        }
      } catch (erro) {
        if (signal?.aborted) {
          throw erro;
        }
        if (erro instanceof ErroRequisicao) {
          throw erro;
        }
        // Timeout do ping ou falha transitória enquanto o Render sobe a instância
        if (navegarEstaOffline()) {
          throw criarErroOffline();
        }
        deveTentarNovamente = true;
      } finally {
        clearTimeout(timerPing);
        signal?.removeEventListener("abort", aoAbortarExterno);
      }

      if (deveTentarNovamente) {
        ativarModoDespertar();
        emitirProgresso();
        const aindaRestaMs = tempoMaximoMs - (Date.now() - inicio);
        if (aindaRestaMs <= 1_500) {
          throw new ErroRequisicao(
            "servidor_dormindo_timeout",
            "O servidor demorou mais de 1 minuto para acordar. Toque em “Tentar de novo” para tentar outra vez.",
            { titulo: "Servidor demorou para responder" }
          );
        }
        await aguardarMs(Math.min(intervaloRetryMs, aindaRestaMs), signal);
      }
    }
  } finally {
    clearTimeout(timerLimiar);
    clearInterval(timerProgresso);
  }
}

/**
 * Identifica respostas 502/503/504 sem JSON estruturado da nossa API FastAPI
 * (cenário típico da página de cold-start / proxy do Render gratuito).
 */
export async function lerCorpoJsonSeguro(resposta) {
  try {
    const tipo = (resposta.headers.get("content-type") || "").toLowerCase();
    if (!tipo.includes("application/json")) return { ehJsonApi: false, corpo: {} };
    const corpo = await resposta.json();
    const ehObjeto = Boolean(corpo && typeof corpo === "object");
    const temEstruturaApi = ehObjeto && ("detail" in corpo || "erros" in corpo);
    return { ehJsonApi: temEstruturaApi, corpo: ehObjeto ? corpo : {} };
  } catch {
    return { ehJsonApi: false, corpo: {} };
  }
}

export async function interpretarErroHttp(resposta, marcarCampo, corpoPreLido = null) {
  const corpo = corpoPreLido ?? (await lerCorpoJsonSeguro(resposta)).corpo;

  if (resposta.status === 422) {
    const erros = Array.isArray(corpo.erros) ? corpo.erros : [];
    const itens = erros.map(({ campo, mensagem }) => {
      if (NOMES_CAMPOS[campo] && marcarCampo) marcarCampo(campo);
      const rotulo = NOMES_CAMPOS[campo] || "Formulário";
      const textoSeguro = typeof mensagem === "string" && mensagem.length < 120 ? mensagem : "valor inválido";
      return `${rotulo}: ${textoSeguro}`;
    });
    return {
      tipo: "validacao",
      titulo: "Revise os dados informados",
      mensagem: "Alguns campos precisam de revisão:",
      itens,
      podeTentarDeNovo: false,
      retryAfterS: 0,
    };
  }

  if (resposta.status === 413) {
    return {
      tipo: "validacao",
      titulo: "Pedido muito grande",
      mensagem: "O texto enviado é longo demais. Encurte o campo de observações e tente de novo.",
      itens: [],
      podeTentarDeNovo: false,
      retryAfterS: 0,
    };
  }

  if (resposta.status === 429) {
    const segundos = Number(resposta.headers.get("Retry-After"));
    const retryAfterS = Number.isFinite(segundos) && segundos > 0 ? Math.ceil(segundos) : 0;
    const espera = retryAfterS > 0
      ? retryAfterS >= 60
        ? ` Tente de novo em cerca de ${Math.ceil(retryAfterS / 60)} minuto(s).`
        : ` Tente de novo em cerca de ${retryAfterS} segundo(s).`
      : " Aguarde alguns instantes e tente de novo.";
    const ehLimiteDiario = typeof corpo.detail === "string" && corpo.detail.includes("hoje");
    const base = ehLimiteDiario
      ? "O site atingiu o limite diário de roteiros gratuitos."
      : "Você atingiu o limite de requisições em pouco tempo.";
    return {
      tipo: "limite_requisicoes",
      titulo: "Limite de requisições atingido",
      mensagem: base + espera,
      itens: [],
      podeTentarDeNovo: true,
      retryAfterS,
    };
  }

  if (resposta.status === 504) {
    return {
      tipo: "ia_lenta",
      titulo: "Resposta lenta da IA",
      mensagem: "A IA demorou mais do que o esperado para montar seu roteiro. Tente de novo ou escolha menos dias.",
      itens: [],
      podeTentarDeNovo: true,
      retryAfterS: 0,
    };
  }

  if (resposta.status === 503) {
    const segundos = Number(resposta.headers.get("Retry-After"));
    if (Number.isFinite(segundos) && segundos > 0) {
      return {
        tipo: "limite_requisicoes",
        titulo: "Muitos pedidos ao mesmo tempo",
        mensagem: "Muitas pessoas estão gerando roteiros agora. Aguarde alguns segundos e tente de novo.",
        itens: [],
        podeTentarDeNovo: true,
        retryAfterS: Math.ceil(segundos),
      };
    }
    return {
      tipo: "ia_fora_do_ar",
      titulo: "IA fora do ar no momento",
      mensagem:
        "O serviço de IA está indisponível neste instante. Você pode tentar de novo em breve ou explorar um roteiro de exemplo.",
      itens: [],
      podeTentarDeNovo: true,
      retryAfterS: 0,
    };
  }

  if (resposta.status === 502 || resposta.status >= 500) {
    return {
      tipo: "ia_fora_do_ar",
      titulo: "IA temporariamente fora do ar",
      mensagem:
        "Não conseguimos resposta do serviço de IA agora. Aguarde alguns instantes e toque em “Tentar de novo”.",
      itens: [],
      podeTentarDeNovo: true,
      retryAfterS: 0,
    };
  }

  return {
    tipo: "erro_desconhecido",
    titulo: "Não foi possível concluir o pedido",
    mensagem: "Ocorreu um problema inesperado ao falar com o servidor. Tente de novo em instantes.",
    itens: [],
    podeTentarDeNovo: true,
    retryAfterS: 0,
  };
}

export function interpretarErroExcecao(erro) {
  if (erro instanceof ErroRequisicao) {
    return {
      tipo: erro.tipo,
      titulo: erro.titulo,
      mensagem: erro.message,
      itens: erro.itens,
      podeTentarDeNovo: erro.podeTentarDeNovo,
      retryAfterS: erro.retryAfterS,
    };
  }

  if (erro && erro.name === "AbortError") {
    return {
      tipo: "ia_lenta",
      titulo: "Resposta lenta da IA",
      mensagem: "A IA demorou além do esperado para responder. Tente de novo ou escolha menos dias.",
      itens: [],
      podeTentarDeNovo: true,
      retryAfterS: 0,
    };
  }

  if (navegarEstaOffline()) {
    return {
      tipo: "offline",
      titulo: "Sem conexão com a internet",
      mensagem: MSG_OFFLINE,
      itens: [],
      podeTentarDeNovo: true,
      retryAfterS: 0,
    };
  }

  return {
    tipo: "rede",
    titulo: "Erro de rede: não conseguimos falar com o servidor",
    mensagem:
      "A conexão falhou no meio do caminho. Pode ser instabilidade na sua internet ou no servidor. Toque em “Tentar de novo”; se o problema continuar, aguarde alguns minutos ou veja um roteiro de exemplo.",
    itens: [],
    podeTentarDeNovo: true,
    retryAfterS: 0,
  };
}

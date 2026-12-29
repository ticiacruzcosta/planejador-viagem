/* Comunicação HTTP com a API FastAPI, chave de idempotência e tradução de erros. */

import { NOMES_CAMPOS } from "./dom.js";

export const TEMPO_LIMITE_MS = 120_000;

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

export async function buscarExemplo(chave) {
  return fetch(`/api/exemplo?destino=${encodeURIComponent(chave)}`);
}

export async function solicitarRoteiro(pedido, signal) {
  return fetch("/api/roteiro", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": gerarChaveIdempotencia(pedido),
    },
    body: JSON.stringify(pedido),
    signal,
  });
}

export async function interpretarErroHttp(resposta, marcarCampo) {
  let corpo = {};
  try {
    corpo = await resposta.json();
  } catch {
    /* resposta sem JSON */
  }

  if (resposta.status === 422) {
    const erros = Array.isArray(corpo.erros) ? corpo.erros : [];
    const itens = erros.map(({ campo, mensagem }) => {
      if (NOMES_CAMPOS[campo] && marcarCampo) marcarCampo(campo);
      const rotulo = NOMES_CAMPOS[campo] || "Formulário";
      const textoSeguro = typeof mensagem === "string" && mensagem.length < 120 ? mensagem : "valor inválido";
      return `${rotulo}: ${textoSeguro}`;
    });
    return { mensagem: "Alguns campos precisam de revisão:", itens };
  }

  if (resposta.status === 429) {
    const segundos = Number(resposta.headers.get("Retry-After"));
    const espera = Number.isFinite(segundos) && segundos > 0
      ? ` Tente novamente em cerca de ${Math.ceil(segundos / 60)} minuto(s).`
      : " Aguarde alguns minutos e tente novamente.";
    const base = typeof corpo.detail === "string" && corpo.detail.includes("hoje")
      ? "O site atingiu o limite diário de roteiros gratuitos."
      : "Você fez muitos pedidos em pouco tempo.";
    return { mensagem: base + espera, itens: [] };
  }

  if (resposta.status === 503) {
    if (resposta.headers.get("Retry-After")) {
      return {
        mensagem: "Muitas pessoas estão gerando roteiros ao mesmo tempo. Aguarde alguns segundos e tente novamente.",
        itens: [],
      };
    }
    return {
      mensagem:
        "A geração personalizada está indisponível neste instante. Toque em “Ver roteiro de exemplo” acima para explorar um roteiro completo.",
      itens: [],
    };
  }

  if (resposta.status === 413) {
    return {
      mensagem: "O texto enviado é longo demais. Encurte o campo de observações e tente novamente.",
      itens: [],
    };
  }

  return {
    mensagem: "Não foi possível gerar o roteiro agora. Aguarde alguns instantes e tente novamente.",
    itens: [],
  };
}

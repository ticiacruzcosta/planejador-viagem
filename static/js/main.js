/* Ponto de entrada do frontend em ES Modules nativos (sem bundler). */

import {
  buscarExemplo,
  criarErroOffline,
  garantirServidorAcordado,
  gerarChaveIdempotencia,
  interpretarErroExcecao,
  interpretarErroHttp,
  JANELA_SERVIDOR_ACORDADO_MS,
  lerCorpoJsonSeguro,
  LIMIAR_IA_LENTA_MS,
  MSG_ACORDANDO_SERVIDOR,
  normalizarChaveExemplo,
  solicitarRoteiro,
  TEMPO_LIMITE_EXEMPLO_MS,
  TEMPO_LIMITE_MS,
} from "./api.js";
import { aoMudarConexao, configurarAvisoConexao, estaOffline } from "./conexao.js";
import { el, mostrarToast } from "./dom.js";
import {
  irParaFormulario,
  renderizarEsqueleto,
  renderizarEstadoSemDados,
  renderizarEstadoVazio,
  renderizarResultado,
} from "./render.js";
import { estado, resetarInteracoes } from "./state.js";
import {
  assinaturaHistorico,
  configurarTema,
  lerEstadoSalvo,
  lerHistoricoSalvo,
  limparDoNavegador,
  pacoteEhValido,
  salvarNoNavegador,
} from "./storage.js";
import {
  configurarAcordeao,
  configurarNavegacaoPorAbas,
  configurarTecladoMovel,
  criarControladorFormulario,
} from "./ui.js";

const refs = {
  form: document.getElementById("form-roteiro"),
  formHeroRapido: document.getElementById("form-hero-rapido"),
  heroDestinoInput: document.getElementById("hero-destino"),
  botao: document.getElementById("botao-gerar"),
  botaoExemplo: document.getElementById("botao-exemplo"),
  botaoVazioExemplo: document.getElementById("botao-vazio-exemplo"),
  cartoesDestino: Array.from(document.querySelectorAll(".card-destino")),
  atalhosRapidos: Array.from(document.querySelectorAll(".chip-atalho")),
  toggleTema: document.getElementById("toggle-tema"),
  caixaErro: document.getElementById("erro"),
  resultado: document.getElementById("resultado"),
  observacoes: document.getElementById("observacoes"),
  contadorObs: document.getElementById("contador-obs"),
  toggleObservacoes: document.getElementById("toggle-observacoes"),
  caixaObservacoes: document.getElementById("caixa-observacoes"),
  toggleFormulario: document.getElementById("toggle-formulario"),
  resumoDiaria: document.getElementById("resumo-diaria"),
  barraRecentes: document.getElementById("barra-recentes"),
  listaRecentes: document.getElementById("lista-recentes"),
};

const textoBotao = refs.botao.querySelector(".botao-texto");
const ctrlForm = criarControladorFormulario(refs);

configurarTecladoMovel();
configurarTema(refs.toggleTema);
configurarAcordeao();
const ctrlAbas = configurarNavegacaoPorAbas();
configurarAvisoConexao({ temRoteiroSalvo: () => Boolean(estado.ultimoRoteiro) });

/* ------------------------------------------------------------------ */
/* Operação em andamento: permite cancelar (pessoa ou queda de internet) */
/* ------------------------------------------------------------------ */
let operacaoAtual = null;
let tentarDeNovoAposReconectar = null;

function iniciarOperacao() {
  const controle = new AbortController();
  const operacao = {
    sinal: controle.signal,
    motivo: "",
    cancelar(motivo = "usuario") {
      if (controle.signal.aborted) return;
      operacao.motivo = motivo;
      controle.abort();
    },
  };
  operacaoAtual = operacao;
  return operacao;
}

function encerrarOperacao(operacao) {
  if (operacaoAtual === operacao) operacaoAtual = null;
}

function checarCancelado(sinal) {
  if (sinal.aborted) throw new DOMException("Operação cancelada", "AbortError");
}

function acaoSecundariaPara(tipo, destino) {
  const verExemplo = { rotulo: "Ver roteiro de exemplo", aoClicar: () => carregarRoteiroDeExemplo(destino) };
  if (tipo === "ia_fora_do_ar" || tipo === "rede") return verExemplo;
  if (tipo === "offline" && estado.cacheExemplos.has(normalizarChaveExemplo(destino))) {
    return { rotulo: "Ver exemplo já baixado", aoClicar: verExemplo.aoClicar };
  }
  return undefined;
}

/** Mostra uma falha traduzida, com “Tentar de novo” e ação alternativa quando fizer sentido. */
function mostrarFalha(erroTraduzido, { aoTentarDeNovo, destino = "", tituloPadrao = "", semExemplo = false } = {}) {
  const tentar = erroTraduzido.podeTentarDeNovo ? aoTentarDeNovo : undefined;
  ctrlForm.mostrarErro(erroTraduzido.mensagem, erroTraduzido.itens, {
    titulo: erroTraduzido.titulo || tituloPadrao,
    aoTentarDeNovo: tentar,
    acaoSecundaria: semExemplo ? undefined : acaoSecundariaPara(erroTraduzido.tipo, destino),
    tipo: erroTraduzido.tipo,
  });
  tentarDeNovoAposReconectar = erroTraduzido.tipo === "offline" ? tentar || null : null;
}

function tratarCancelamento(motivo, aoTentarDeNovo, destino, mensagemOffline) {
  if (motivo === "offline") {
    mostrarFalha(interpretarErroExcecao(criarErroOffline(mensagemOffline)), { aoTentarDeNovo, destino });
    return;
  }
  mostrarToast("Carregamento cancelado. Seus dados continuam no formulário.");
}

aoMudarConexao((online) => {
  if (!online) {
    // Interrompe na hora em vez de esperar o tempo limite da requisição.
    if (operacaoAtual) operacaoAtual.cancelar("offline");
    return;
  }
  if (ctrlForm.tipoErroAtual() === "offline") {
    const tentar = tentarDeNovoAposReconectar;
    tentarDeNovoAposReconectar = null;
    ctrlForm.mostrarErro("A internet voltou. Toque em “Tentar de novo” para continuar de onde parou.", [], {
      titulo: "Conexão restabelecida",
      aoTentarDeNovo: tentar || undefined,
      tipo: "reconectado",
      variante: "ok",
      focar: false,
    });
  }
});

function servidorEstaQuente() {
  return estado.servidorAcordadoEm > 0 && Date.now() - estado.servidorAcordadoEm < JANELA_SERVIDOR_ACORDADO_MS;
}

function marcarServidorAcordado() {
  estado.servidorAcordadoEm = Date.now();
}

function invalidarServidorAcordado() {
  estado.servidorAcordadoEm = 0;
}

function definirOcupado(ocupado, modo = "ia") {
  estado.emAndamento = ocupado;
  refs.botao.disabled = ocupado;
  if (refs.botaoExemplo) refs.botaoExemplo.disabled = ocupado;
  for (const card of refs.cartoesDestino) card.disabled = ocupado;
  for (const atalho of refs.atalhosRapidos) atalho.disabled = ocupado;

  const ocupadoBotaoPrincipal = ocupado && (modo === "ia" || modo === "acordando");
  refs.botao.setAttribute("aria-busy", String(ocupadoBotaoPrincipal));
  refs.resultado.setAttribute("aria-busy", String(ocupado));

  if (ocupado && modo === "acordando") {
    textoBotao.textContent = "Acordando servidor…";
  } else if (ocupado && modo === "ia") {
    textoBotao.textContent = "Gerando seu roteiro…";
  } else {
    textoBotao.textContent = "Gerar roteiro com IA";
  }
}

function restaurarVisaoAnterior(backupAnterior) {
  if (backupAnterior) {
    exibirResultado(backupAnterior.pedido, backupAnterior.dados, { rolar: false });
  } else {
    renderizarEstadoVazio(refs.resultado, carregarRoteiroDeExemplo);
  }
}

const callbacksResultado = {
  aoSalvar: () => salvarNoNavegador(atualizarBarraRecentes),
  aoLimpar: () => {
    limparDoNavegador(atualizarBarraRecentes);
    ctrlAbas.definirIndicadorRoteiro(false);
    renderizarEstadoVazio(refs.resultado, carregarRoteiroDeExemplo);
    mostrarToast("Visualização do roteiro limpa");
  },
};

function exibirResultado(pedido, dados, opcoes = { rolar: true }, extras = {}) {
  const temDias = Array.isArray(dados?.roteiro?.dias) && dados.roteiro.dias.length > 0;
  if (opcoes.ativarAba !== false) {
    ctrlAbas.ativarAba("resultado", { rolar: opcoes.rolar !== false });
  }
  renderizarResultado(refs.resultado, pedido, dados, { ...callbacksResultado, ...extras }, opcoes);
  ctrlForm.mostrarToggleFormulario(temDias);
  ctrlAbas.definirIndicadorRoteiro(temDias);
}

function atualizarBarraRecentes() {
  if (!refs.barraRecentes || !refs.listaRecentes) return;
  const historico = lerHistoricoSalvo();
  if (!historico.length) {
    refs.barraRecentes.hidden = true;
    refs.listaRecentes.replaceChildren();
    return;
  }

  const chaveAtual = estado.ultimoRoteiro ? assinaturaHistorico(estado.ultimoRoteiro.pedido) : "";
  const botoes = historico.map((item) => {
    const nomeCurto = item.pedido.destino.split(",")[0].trim().slice(0, 22);
    const ehAtual = assinaturaHistorico(item.pedido) === chaveAtual;
    const btn = el("button", {
      classe: "chip-recente",
      texto: `${nomeCurto} · ${item.pedido.dias}d`,
      attrs: {
        type: "button",
        "aria-current": ehAtual ? "true" : "false",
        title: `Abrir roteiro salvo de ${item.pedido.destino}`,
      },
    });
    btn.addEventListener("click", () => {
      if (estado.emAndamento) return;
      estado.ultimoRoteiro = { pedido: item.pedido, dados: item.dados };
      estado.atividadesExcluidas = new Set(item.atividadesExcluidas);
      estado.bagagemMarcada = new Set(item.bagagemMarcada);
      estado.bagagemExtra = [...item.bagagemExtra];
      ctrlForm.preencherFormulario(item.pedido);
      salvarNoNavegador(atualizarBarraRecentes);
      exibirResultado(item.pedido, item.dados);
      mostrarToast(`Roteiro de ${nomeCurto} carregado`);
    });
    return btn;
  });

  refs.listaRecentes.replaceChildren(...botoes);
  refs.barraRecentes.hidden = false;
}

function aplicarPacoteExemplo(pacote) {
  resetarInteracoes();
  estado.ultimoRoteiro = { pedido: pacote.pedido, dados: pacote.dados };
  ctrlForm.preencherFormulario(pacote.pedido);
  salvarNoNavegador(atualizarBarraRecentes);
  exibirResultado(pacote.pedido, pacote.dados);
}

async function acordarServidorComPainel(obterPainel, { atualizarBotao = true, signal } = {}) {
  const resultado = await garantirServidorAcordado({
    signal,
    aoAcordar: () => {
      if (atualizarBotao) definirOcupado(true, "acordando");
      const painel = obterPainel();
      painel.atualizar({
        mensagem: MSG_ACORDANDO_SERVIDOR,
        detalhe:
          "O servidor gratuito hiberna após um período sem acesso. Assim que acordar, vamos tentar de novo automaticamente.",
        progresso: 8,
        modo: "acordando",
        textoProgresso: "Iniciando...",
      });
    },
    aoProgresso: ({ porcentagem, segundos, tentativa }) => {
      const painel = obterPainel();
      const detalhe =
        tentativa > 1
          ? `Tentando conectar automaticamente (tentativa ${tentativa})... Assim que responder, continuamos seu pedido.`
          : "O servidor gratuito hiberna após um período sem acesso. Assim que acordar, vamos tentar de novo automaticamente.";
      painel.atualizar({
        mensagem: MSG_ACORDANDO_SERVIDOR,
        detalhe,
        progresso: porcentagem,
        modo: "acordando",
        textoProgresso: `${segundos}s · ${porcentagem}%`,
      });
    },
  });
  marcarServidorAcordado();
  return resultado;
}

async function carregarRoteiroDeExemplo(destinoPreferido = "") {
  if (estado.emAndamento) return;
  ctrlForm.esconderErro();
  ctrlForm.limparMarcacoesDeErro();

  const consulta = destinoPreferido || document.getElementById("destino").value || "lisboa";
  const chave = normalizarChaveExemplo(consulta);

  if (estado.cacheExemplos.has(chave)) {
    aplicarPacoteExemplo(estado.cacheExemplos.get(chave));
    return;
  }

  if (estaOffline()) {
    mostrarFalha(interpretarErroExcecao(criarErroOffline()), {
      aoTentarDeNovo: () => carregarRoteiroDeExemplo(destinoPreferido),
      destino: consulta,
      semExemplo: true,
    });
    return;
  }

  const backupAnterior = estado.ultimoRoteiro;
  const op = iniciarOperacao();
  let painelProgresso = null;
  const garantirPainel = (mensagem = MSG_ACORDANDO_SERVIDOR, detalhe, modo = "acordando", progresso = 8) => {
    if (!painelProgresso) {
      painelProgresso = renderizarEsqueleto(refs.resultado, 3, {
        mensagem,
        detalhe: detalhe || "Assim que o servidor responder, carregamos o roteiro de exemplo automaticamente.",
        progresso,
        modo,
        aoCancelar: () => op.cancelar("usuario"),
      });
    }
    return painelProgresso;
  };

  definirOcupado(true, "exemplo");
  garantirPainel(
    "Carregando roteiro de exemplo...",
    "Buscando um roteiro completo para você explorar.",
    "normal",
    null
  );
  let temporizador = null;

  const tentarBuscarExemplo = async (jaRetentouAposAcordar = false) => {
    checarCancelado(op.sinal);
    const controle = new AbortController();
    const aoCancelarOp = () => controle.abort();
    op.sinal.addEventListener("abort", aoCancelarOp, { once: true });
    temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_EXEMPLO_MS);

    try {
      const resposta = await buscarExemplo(chave, controle.signal);
      if (!resposta.ok) {
        const { ehJsonApi, corpo } = await lerCorpoJsonSeguro(resposta);
        if ([502, 503, 504].includes(resposta.status) && !ehJsonApi && !jaRetentouAposAcordar) {
          clearTimeout(temporizador);
          invalidarServidorAcordado();
          await acordarServidorComPainel(garantirPainel, { atualizarBotao: false, signal: op.sinal });
          garantirPainel().atualizar({
            mensagem: "Servidor pronto! Carregando roteiro de exemplo...",
            detalhe: "Tentando de novo automaticamente.",
            progresso: null,
            modo: "normal",
            textoProgresso: "Conectado",
          });
          return tentarBuscarExemplo(true);
        }
        if (painelProgresso) restaurarVisaoAnterior(backupAnterior);
        const erroTraduzido = await interpretarErroHttp(resposta, null, corpo);
        mostrarFalha(erroTraduzido, {
          aoTentarDeNovo: () => carregarRoteiroDeExemplo(destinoPreferido),
          destino: consulta,
          tituloPadrao: "Não foi possível carregar o exemplo",
          semExemplo: true,
        });
        return;
      }

      marcarServidorAcordado();
      let pacote = null;
      try {
        pacote = await resposta.json();
      } catch {
        pacote = null;
      }
      if (pacoteEhValido(pacote) && pacote.dados.roteiro.dias.length > 0) {
        estado.cacheExemplos.set(chave, pacote);
        aplicarPacoteExemplo(pacote);
      } else {
        renderizarEstadoSemDados(refs.resultado, {
          titulo: "Exemplo indisponível no momento",
          mensagem: "O roteiro de exemplo voltou vazio ou em um formato inesperado.",
          dica: "Você pode tentar carregar de novo ou preencher o formulário acima para criar seu próprio roteiro.",
          acoes: [
            { rotulo: "Tentar de novo", aoClicar: () => carregarRoteiroDeExemplo(destinoPreferido), principal: true },
            { rotulo: "Ir para o formulário", aoClicar: irParaFormulario },
          ],
        });
      }
    } finally {
      clearTimeout(temporizador);
      op.sinal.removeEventListener("abort", aoCancelarOp);
    }
  };

  try {
    if (!servidorEstaQuente()) {
      const { acordou } = await acordarServidorComPainel(garantirPainel, {
        atualizarBotao: false,
        signal: op.sinal,
      });
      if (acordou && painelProgresso) {
        painelProgresso.atualizar({
          mensagem: "Servidor pronto! Carregando roteiro de exemplo...",
          detalhe: "Tentando de novo automaticamente.",
          progresso: null,
          modo: "normal",
          textoProgresso: "Conectado",
        });
      }
    }
    await tentarBuscarExemplo(false);
  } catch (erro) {
    if (painelProgresso) restaurarVisaoAnterior(backupAnterior);
    if (op.sinal.aborted) {
      tratarCancelamento(
        op.motivo,
        () => carregarRoteiroDeExemplo(destinoPreferido),
        consulta,
        "A conexão caiu enquanto carregávamos o exemplo. Verifique sua internet e toque em “Tentar de novo”."
      );
      return;
    }
    const erroTraduzido = interpretarErroExcecao(erro);
    if (erroTraduzido.tipo === "ia_lenta") {
      erroTraduzido.mensagem = "O carregamento do exemplo demorou mais do que o esperado. Toque em “Tentar de novo”.";
    }
    mostrarFalha(erroTraduzido, {
      aoTentarDeNovo: () => carregarRoteiroDeExemplo(destinoPreferido),
      destino: consulta,
      tituloPadrao: "Falha ao carregar exemplo",
      semExemplo: true,
    });
  } finally {
    clearTimeout(temporizador);
    encerrarOperacao(op);
    definirOcupado(false);
  }
}

async function executarGeracaoRoteiro(pedido) {
  if (estado.emAndamento) return;

  ctrlForm.esconderErro();
  ctrlForm.limparMarcacoesDeErro();

  if (estaOffline()) {
    mostrarFalha(interpretarErroExcecao(criarErroOffline()), {
      aoTentarDeNovo: () => executarGeracaoRoteiro(pedido),
      destino: pedido.destino,
    });
    return;
  }

  const backupAnterior = estado.ultimoRoteiro;
  const op = iniciarOperacao();
  definirOcupado(true, "ia");
  ctrlAbas.ativarAba("resultado", { rolar: true });

  const ETAPAS_GERACAO = [
    "Entendendo seu destino",
    "Escolhendo passeios",
    "Conferindo o orçamento",
    "Finalizando os detalhes",
  ];

  const painelProgresso = renderizarEsqueleto(refs.resultado, pedido.dias, {
    mensagem: "Gerando seu roteiro…",
    detalhe: "Analisando seu destino, época e ritmo para montar a programação.",
    progresso: 15,
    etapas: ETAPAS_GERACAO,
    etapaAtiva: 0,
    textoProgresso: "Etapa 1 de 4",
    anuncio: "Gerando seu roteiro. Etapa 1 de 4: Entendendo seu destino.",
    modo: "normal",
    aoCancelar: () => op.cancelar("usuario"),
  });

  const chaveIdempotencia = gerarChaveIdempotencia(pedido);

  const dispararPedidoIA = async (jaRetentouAposAcordar = false) => {
    checarCancelado(op.sinal);
    const controle = new AbortController();
    const aoCancelarOp = () => controle.abort();
    op.sinal.addEventListener("abort", aoCancelarOp, { once: true });

    const inicioChamadaIA = Date.now();
    const temporizadorTimeout = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
    let intervaloIaLenta = null;

    const agendarEtapas = [
      { atrasoMs: 3_500, indice: 1, progresso: 40, detalhe: "Selecionando atrações, refeições e deslocamentos compatíveis." },
      { atrasoMs: 8_500, indice: 2, progresso: 68, detalhe: "Calculando estimativas por categoria para caber no seu orçamento." },
      { atrasoMs: 14_000, indice: 3, progresso: 85, detalhe: "Organizando a lista de bagagem e revisando os horários." },
    ];
    const timersEtapas = agendarEtapas.map((etapa) =>
      setTimeout(() => {
        const nomeEtapa = ETAPAS_GERACAO[etapa.indice];
        painelProgresso.atualizar({
          etapaAtiva: etapa.indice,
          progresso: etapa.progresso,
          detalhe: etapa.detalhe,
          textoProgresso: `Etapa ${etapa.indice + 1} de ${ETAPAS_GERACAO.length}`,
          anuncio: `Etapa ${etapa.indice + 1} de ${ETAPAS_GERACAO.length}: ${nomeEtapa}.`,
        });
      }, etapa.atrasoMs)
    );

    const temporizadorIaLenta = setTimeout(() => {
      const atualizarProgressoIaLenta = (primeiroAviso = false) => {
        const decorridoMs = Date.now() - inicioChamadaIA;
        const segundos = Math.floor(decorridoMs / 1000);
        const porcentagem = Math.min(94, Math.max(85, Math.round((decorridoMs / TEMPO_LIMITE_MS) * 95)));
        painelProgresso.atualizar({
          mensagem: "Passou de 20s — a IA está finalizando seu roteiro…",
          detalhe:
            "Roteiros mais detalhados ou horários de pico podem levar um pouco mais. Você pode aguardar ou cancelar para ajustar os dados.",
          progresso: porcentagem,
          etapaAtiva: 3,
          modo: "ia-lenta",
          textoProgresso: `${segundos}s · aguardando IA`,
          anuncio: primeiroAviso
            ? "A geração passou de 20 segundos e continua em andamento. Você pode aguardar ou cancelar."
            : undefined,
        });
      };
      atualizarProgressoIaLenta(true);
      intervaloIaLenta = setInterval(() => atualizarProgressoIaLenta(false), 1000);
    }, LIMIAR_IA_LENTA_MS);

    try {
      const resposta = await solicitarRoteiro(pedido, controle.signal, chaveIdempotencia);
      if (!resposta.ok) {
        const { ehJsonApi, corpo } = await lerCorpoJsonSeguro(resposta);
        if ([502, 503, 504].includes(resposta.status) && !ehJsonApi && !jaRetentouAposAcordar) {
          clearTimeout(temporizadorTimeout);
          clearTimeout(temporizadorIaLenta);
          clearInterval(intervaloIaLenta);
          for (const t of timersEtapas) clearTimeout(t);
          invalidarServidorAcordado();
          await acordarServidorComPainel(() => painelProgresso, { atualizarBotao: true, signal: op.sinal });
          definirOcupado(true, "ia");
          painelProgresso.atualizar({
            mensagem: "Servidor acordado! Gerando seu roteiro…",
            detalhe: "Tentando de novo automaticamente o seu pedido.",
            progresso: 15,
            etapaAtiva: 0,
            modo: "normal",
            textoProgresso: "Etapa 1 de 4",
            anuncio: "Servidor acordado. Reiniciando a geração do roteiro.",
          });
          return dispararPedidoIA(true);
        }

        restaurarVisaoAnterior(backupAnterior);
        const erroTraduzido = await interpretarErroHttp(resposta, ctrlForm.marcarCampo, corpo);
        mostrarFalha(erroTraduzido, {
          aoTentarDeNovo: () => executarGeracaoRoteiro(pedido),
          destino: pedido.destino,
        });
        return;
      }

      marcarServidorAcordado();
      let dados = null;
      try {
        dados = await resposta.json();
      } catch {
        dados = null; // corpo vazio ou JSON inválido (ex.: página de erro de proxy)
      }
      if (!pacoteEhValido({ pedido, dados })) {
        restaurarVisaoAnterior(backupAnterior);
        ctrlForm.mostrarErro("O servidor respondeu em um formato inesperado. Toque em “Tentar de novo”.", [], {
          titulo: "Resposta inesperada",
          aoTentarDeNovo: () => executarGeracaoRoteiro(pedido),
          tipo: "erro_desconhecido",
        });
        return;
      }
      resetarInteracoes();
      estado.ultimoRoteiro = { pedido, dados };
      salvarNoNavegador(atualizarBarraRecentes);
      exibirResultado(pedido, dados, { rolar: true }, { aoTentarDeNovo: () => executarGeracaoRoteiro(pedido) });
      if (dados.roteiro.dias.length > 0) {
        mostrarToast("Roteiro gerado e orçamento auditado!");
      }
    } finally {
      clearTimeout(temporizadorTimeout);
      clearTimeout(temporizadorIaLenta);
      clearInterval(intervaloIaLenta);
      for (const t of timersEtapas) clearTimeout(t);
      op.sinal.removeEventListener("abort", aoCancelarOp);
    }
  };

  try {
    if (!servidorEstaQuente()) {
      const { acordou } = await acordarServidorComPainel(() => painelProgresso, {
        atualizarBotao: true,
        signal: op.sinal,
      });
      if (acordou) {
        definirOcupado(true, "ia");
        painelProgresso.atualizar({
          mensagem: "Servidor acordado! Gerando seu roteiro com IA...",
          detalhe: "Tentando de novo automaticamente o seu pedido.",
          progresso: null,
          modo: "normal",
          textoProgresso: "Conectado",
        });
      }
    }
    await dispararPedidoIA(false);
  } catch (erro) {
    restaurarVisaoAnterior(backupAnterior);
    if (op.sinal.aborted) {
      tratarCancelamento(
        op.motivo,
        () => executarGeracaoRoteiro(pedido),
        pedido.destino,
        "A conexão caiu durante a geração do roteiro. Seus dados continuam preenchidos — toque em “Tentar de novo” quando a internet voltar."
      );
      return;
    }
    const erroTraduzido = interpretarErroExcecao(erro);
    mostrarFalha(erroTraduzido, {
      aoTentarDeNovo: () => executarGeracaoRoteiro(pedido),
      destino: pedido.destino,
    });
  } finally {
    encerrarOperacao(op);
    definirOcupado(false);
  }
}

/* Gatilhos de exemplos e destinos populares */
if (refs.botaoExemplo) {
  refs.botaoExemplo.addEventListener("click", () => carregarRoteiroDeExemplo());
}
if (refs.botaoVazioExemplo) {
  refs.botaoVazioExemplo.addEventListener("click", () => carregarRoteiroDeExemplo("lisboa"));
}
for (const atalho of refs.atalhosRapidos) {
  atalho.addEventListener("click", () => {
    carregarRoteiroDeExemplo(atalho.dataset.exemploChave || "lisboa");
  });
}
for (const card of refs.cartoesDestino) {
  card.addEventListener("click", () => {
    if (estado.emAndamento) return;
    const d = card.dataset;
    ctrlForm.preencherFormulario({
      destino: d.destino,
      dias: Number(d.dias),
      viajantes: Number(d.viajantes),
      orcamento_brl: Number(d.orcamento),
      epoca: d.epoca,
      interesses: (d.interesses || "").split(",").map((s) => s.trim()).filter(Boolean),
      ritmo: d.ritmo,
      observacoes: d.obs,
    });
    carregarRoteiroDeExemplo(d.destino || "lisboa");
  });
}

/* Envio do formulário principal */
refs.form.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (estado.emAndamento) return;

  ctrlForm.esconderErro();
  ctrlForm.limparMarcacoesDeErro();

  const pedido = ctrlForm.lerFormulario();
  const errosLocais = ctrlForm.validarNoNavegador(pedido);
  if (errosLocais.length) {
    for (const { campo, mensagem } of errosLocais) {
      ctrlForm.marcarCampo(campo, mensagem);
    }
    ctrlForm.focarPrimeiroErro();
    return;
  }

  await executarGeracaoRoteiro(pedido);
});

/* Restauração do último estado salvo */
try {
  const migrado = lerEstadoSalvo();
  if (!migrado) {
    atualizarBarraRecentes();
  } else {
    estado.ultimoRoteiro = { pedido: migrado.pedido, dados: migrado.dados };
    estado.atividadesExcluidas = new Set(migrado.atividadesExcluidas);
    estado.bagagemMarcada = new Set(migrado.bagagemMarcada);
    estado.bagagemExtra = [...migrado.bagagemExtra];
    salvarNoNavegador(atualizarBarraRecentes);
    ctrlForm.preencherFormulario(migrado.pedido);
    exibirResultado(migrado.pedido, migrado.dados, { rolar: false, ativarAba: false });
  }
} catch {
  limparDoNavegador(atualizarBarraRecentes);
}

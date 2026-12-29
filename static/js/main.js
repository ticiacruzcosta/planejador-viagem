/* Ponto de entrada do frontend em ES Modules nativos (sem bundler). */

import {
  buscarExemplo,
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
import { el, mostrarToast } from "./dom.js";
import { renderizarEsqueleto, renderizarEstadoVazio, renderizarResultado } from "./render.js";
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
  configurarScrollSpy,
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
  sliderOrcamento: document.getElementById("slider-orcamento"),
  resumoDiaria: document.getElementById("resumo-diaria"),
  barraRecentes: document.getElementById("barra-recentes"),
  listaRecentes: document.getElementById("lista-recentes"),
};

const textoBotao = refs.botao.querySelector(".botao-texto");
const ctrlForm = criarControladorFormulario(refs);

configurarTecladoMovel();
configurarTema(refs.toggleTema);
configurarAcordeao();
configurarScrollSpy();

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
    textoBotao.textContent = "Acordando servidor...";
  } else if (ocupado && modo === "ia") {
    textoBotao.textContent = "Gerando roteiro...";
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
    renderizarEstadoVazio(refs.resultado, carregarRoteiroDeExemplo);
    mostrarToast("Visualização do roteiro limpa");
  },
};

function exibirResultado(pedido, dados, opcoes = { rolar: true }) {
  renderizarResultado(refs.resultado, pedido, dados, callbacksResultado, opcoes);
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

async function acordarServidorComPainel(obterPainel, { atualizarBotao = true } = {}) {
  const resultado = await garantirServidorAcordado({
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

  const backupAnterior = estado.ultimoRoteiro;
  let painelProgresso = null;
  const garantirPainel = () => {
    if (!painelProgresso) {
      painelProgresso = renderizarEsqueleto(refs.resultado, 3, {
        mensagem: MSG_ACORDANDO_SERVIDOR,
        detalhe: "Assim que o servidor responder, carregamos o roteiro de exemplo automaticamente.",
        progresso: 8,
        modo: "acordando",
      });
    }
    return painelProgresso;
  };

  definirOcupado(true, "exemplo");
  let temporizador = null;

  const tentarBuscarExemplo = async (jaRetentouAposAcordar = false) => {
    const controle = new AbortController();
    temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_EXEMPLO_MS);

    try {
      const resposta = await buscarExemplo(chave, controle.signal);
      if (!resposta.ok) {
        const { ehJsonApi, corpo } = await lerCorpoJsonSeguro(resposta);
        if ([502, 503, 504].includes(resposta.status) && !ehJsonApi && !jaRetentouAposAcordar) {
          clearTimeout(temporizador);
          invalidarServidorAcordado();
          await acordarServidorComPainel(garantirPainel, { atualizarBotao: false });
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
        ctrlForm.mostrarErro(erroTraduzido.mensagem, erroTraduzido.itens, {
          titulo: erroTraduzido.titulo || "Não foi possível carregar o exemplo",
          aoTentarDeNovo: () => carregarRoteiroDeExemplo(destinoPreferido),
        });
        return;
      }

      marcarServidorAcordado();
      const pacote = await resposta.json();
      if (pacoteEhValido(pacote)) {
        estado.cacheExemplos.set(chave, pacote);
        aplicarPacoteExemplo(pacote);
      } else {
        if (painelProgresso) restaurarVisaoAnterior(backupAnterior);
        ctrlForm.mostrarErro("Não foi possível carregar o roteiro de exemplo agora.", [], {
          titulo: "Resposta inesperada",
          aoTentarDeNovo: () => carregarRoteiroDeExemplo(destinoPreferido),
        });
      }
    } finally {
      clearTimeout(temporizador);
    }
  };

  try {
    if (!servidorEstaQuente()) {
      const { acordou } = await acordarServidorComPainel(garantirPainel, { atualizarBotao: false });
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
    const erroTraduzido = interpretarErroExcecao(erro);
    const mensagem =
      erroTraduzido.tipo === "ia_lenta"
        ? "O carregamento do exemplo demorou mais do que o esperado. Toque em “Tentar de novo”."
        : erroTraduzido.mensagem;
    ctrlForm.mostrarErro(mensagem, erroTraduzido.itens, {
      titulo: erroTraduzido.titulo || "Falha ao carregar exemplo",
      aoTentarDeNovo: () => carregarRoteiroDeExemplo(destinoPreferido),
    });
  } finally {
    clearTimeout(temporizador);
    definirOcupado(false);
  }
}

async function executarGeracaoRoteiro(pedido) {
  if (estado.emAndamento) return;

  ctrlForm.esconderErro();
  ctrlForm.limparMarcacoesDeErro();

  const backupAnterior = estado.ultimoRoteiro;
  definirOcupado(true, "ia");

  const painelProgresso = renderizarEsqueleto(refs.resultado, pedido.dias, {
    mensagem: "Montando seu roteiro dia a dia e conferindo o orçamento...",
    detalhe: "Conectando ao servidor e preparando sua programação personalizada.",
    progresso: null,
    modo: "normal",
  });

  const chaveIdempotencia = gerarChaveIdempotencia(pedido);

  const dispararPedidoIA = async (jaRetentouAposAcordar = false) => {
    const controle = new AbortController();
    const inicioChamadaIA = Date.now();
    const temporizadorTimeout = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
    let intervaloIaLenta = null;

    const temporizadorIaLenta = setTimeout(() => {
      const atualizarProgressoIaLenta = () => {
        const decorridoMs = Date.now() - inicioChamadaIA;
        const segundos = Math.floor(decorridoMs / 1000);
        const porcentagem = Math.min(92, Math.max(25, Math.round((decorridoMs / TEMPO_LIMITE_MS) * 95)));
        painelProgresso.atualizar({
          mensagem: "A IA está demorando mais do que o normal para responder...",
          detalhe:
            "Roteiros mais longos ou horários de pico podem levar um pouco mais. Continuamos aguardando automaticamente.",
          progresso: porcentagem,
          modo: "ia-lenta",
          textoProgresso: `${segundos}s · aguardando IA`,
        });
      };
      atualizarProgressoIaLenta();
      intervaloIaLenta = setInterval(atualizarProgressoIaLenta, 1000);
    }, LIMIAR_IA_LENTA_MS);

    try {
      const resposta = await solicitarRoteiro(pedido, controle.signal, chaveIdempotencia);
      if (!resposta.ok) {
        const { ehJsonApi, corpo } = await lerCorpoJsonSeguro(resposta);
        if ([502, 503, 504].includes(resposta.status) && !ehJsonApi && !jaRetentouAposAcordar) {
          clearTimeout(temporizadorTimeout);
          clearTimeout(temporizadorIaLenta);
          clearInterval(intervaloIaLenta);
          invalidarServidorAcordado();
          await acordarServidorComPainel(() => painelProgresso, { atualizarBotao: true });
          definirOcupado(true, "ia");
          painelProgresso.atualizar({
            mensagem: "Servidor acordado! Gerando seu roteiro com IA...",
            detalhe: "Tentando de novo automaticamente o seu pedido.",
            progresso: null,
            modo: "normal",
            textoProgresso: "Conectado",
          });
          return dispararPedidoIA(true);
        }

        restaurarVisaoAnterior(backupAnterior);
        const erroTraduzido = await interpretarErroHttp(resposta, ctrlForm.marcarCampo, corpo);
        ctrlForm.mostrarErro(erroTraduzido.mensagem, erroTraduzido.itens, {
          titulo: erroTraduzido.titulo,
          aoTentarDeNovo: erroTraduzido.podeTentarDeNovo ? () => executarGeracaoRoteiro(pedido) : undefined,
          acaoSecundaria:
            erroTraduzido.tipo === "ia_fora_do_ar"
              ? { rotulo: "Ver roteiro de exemplo", aoClicar: () => carregarRoteiroDeExemplo(pedido.destino) }
              : undefined,
        });
        return;
      }

      marcarServidorAcordado();
      const dados = await resposta.json();
      resetarInteracoes();
      estado.ultimoRoteiro = { pedido, dados };
      salvarNoNavegador(atualizarBarraRecentes);
      exibirResultado(pedido, dados);
      mostrarToast("Roteiro gerado e orçamento auditado!");
    } finally {
      clearTimeout(temporizadorTimeout);
      clearTimeout(temporizadorIaLenta);
      clearInterval(intervaloIaLenta);
    }
  };

  try {
    if (!servidorEstaQuente()) {
      const { acordou } = await acordarServidorComPainel(() => painelProgresso, { atualizarBotao: true });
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
    const erroTraduzido = interpretarErroExcecao(erro);
    ctrlForm.mostrarErro(erroTraduzido.mensagem, erroTraduzido.itens, {
      titulo: erroTraduzido.titulo,
      aoTentarDeNovo: erroTraduzido.podeTentarDeNovo ? () => executarGeracaoRoteiro(pedido) : undefined,
      acaoSecundaria:
        erroTraduzido.tipo === "ia_fora_do_ar"
          ? { rotulo: "Ver roteiro de exemplo", aoClicar: () => carregarRoteiroDeExemplo(pedido.destino) }
          : undefined,
    });
  } finally {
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
    const textos = errosLocais.map(({ campo, mensagem }) => {
      ctrlForm.marcarCampo(campo);
      return mensagem;
    });
    ctrlForm.mostrarErro("Revise os campos destacados:", textos, {
      titulo: "Faltam alguns dados da viagem",
    });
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
    exibirResultado(migrado.pedido, migrado.dados, { rolar: false });
  }
} catch {
  limparDoNavegador(atualizarBarraRecentes);
}

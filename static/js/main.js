/* Ponto de entrada do frontend em ES Modules nativos (sem bundler). */

import {
  buscarExemplo,
  interpretarErroHttp,
  normalizarChaveExemplo,
  solicitarRoteiro,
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

function definirOcupado(ocupado, modo = "ia") {
  estado.emAndamento = ocupado;
  refs.botao.disabled = ocupado;
  if (refs.botaoExemplo) refs.botaoExemplo.disabled = ocupado;
  for (const card of refs.cartoesDestino) card.disabled = ocupado;
  for (const atalho of refs.atalhosRapidos) atalho.disabled = ocupado;

  const gerandoIA = ocupado && modo === "ia";
  refs.botao.setAttribute("aria-busy", String(gerandoIA));
  refs.resultado.setAttribute("aria-busy", String(ocupado));
  textoBotao.textContent = gerandoIA ? "Gerando roteiro..." : "Gerar roteiro com IA";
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

  definirOcupado(true, "exemplo");
  try {
    const resposta = await buscarExemplo(chave);
    if (!resposta.ok) {
      ctrlForm.mostrarErro("Não foi possível carregar o roteiro de exemplo agora.");
      return;
    }
    const pacote = await resposta.json();
    if (pacoteEhValido(pacote)) {
      estado.cacheExemplos.set(chave, pacote);
      aplicarPacoteExemplo(pacote);
    } else {
      ctrlForm.mostrarErro("Não foi possível carregar o roteiro de exemplo agora.");
    }
  } catch {
    ctrlForm.mostrarErro("Falha de conexão ao carregar o roteiro de exemplo.");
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
    ctrlForm.mostrarErro("Revise os campos destacados:", textos);
    return;
  }

  const backupAnterior = estado.ultimoRoteiro;
  definirOcupado(true, "ia");
  renderizarEsqueleto(refs.resultado, pedido.dias);

  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  try {
    const resposta = await solicitarRoteiro(pedido, controle.signal);
    if (!resposta.ok) {
      if (backupAnterior) {
        exibirResultado(backupAnterior.pedido, backupAnterior.dados, { rolar: false });
      } else {
        renderizarEstadoVazio(refs.resultado, carregarRoteiroDeExemplo);
      }
      const erroTraduzido = await interpretarErroHttp(resposta, ctrlForm.marcarCampo);
      ctrlForm.mostrarErro(erroTraduzido.mensagem, erroTraduzido.itens);
      return;
    }
    const dados = await resposta.json();
    resetarInteracoes();
    estado.ultimoRoteiro = { pedido, dados };
    salvarNoNavegador(atualizarBarraRecentes);
    exibirResultado(pedido, dados);
    mostrarToast("Roteiro gerado e orçamento auditado!");
  } catch (erro) {
    if (backupAnterior) {
      exibirResultado(backupAnterior.pedido, backupAnterior.dados, { rolar: false });
    } else {
      renderizarEstadoVazio(refs.resultado, carregarRoteiroDeExemplo);
    }
    if (erro && erro.name === "AbortError") {
      ctrlForm.mostrarErro("A geração demorou além do esperado. Tente novamente ou escolha menos dias.");
    } else {
      ctrlForm.mostrarErro("Sem conexão com o servidor. Verifique sua internet e tente novamente.");
    }
  } finally {
    clearTimeout(temporizador);
    definirOcupado(false);
  }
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

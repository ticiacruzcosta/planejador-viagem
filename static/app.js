/* Planejador de Viagem com IA — frontend em JavaScript puro.
 *
 * Segurança: textos vindos da IA nunca são interpretados como HTML.
 * Todos os nós são criados via document.createElement e preenchidos com
 * textContent, bloqueando injeção de scripts na origem.
 */
"use strict";

const TEMPO_LIMITE_MS = 120_000;

/* Versionamento e migração de dados salvos no dispositivo */
const VERSAO_ESTADO = 2;
const CHAVE_STORAGE = "voyage_ia_estado_v2";
const CHAVE_LEGADA_V1 = "voyage_ia_ultimo_roteiro_v1";
const CHAVE_HISTORICO = "voyage_ia_historico_v1";
const MAX_HISTORICO = 4;

const VERSAO_TEMA = 1;
const CHAVE_TEMA = "voyage_ia_tema_v1";
const CHAVE_TEMA_LEGADA = "voyage_ia_tema";

const ROTULOS_PERIODO = { manha: "Manhã", tarde: "Tarde", noite: "Noite" };
const ROTULOS_CATEGORIA = {
  hospedagem: "Hospedagem",
  passeio: "Passeios",
  refeicao: "Refeições",
  transporte: "Transporte",
};
const ROTULO_SELO = { passeio: "Passeio", refeicao: "Refeição", transporte: "Transporte" };

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (valor) => moeda.format(Number(valor) || 0);

/* Atalho seguro para criar elementos com texto puro */
function el(tag, opcoes = {}, filhos = []) {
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

/* ------------------------------------------------------------------ */
/* Referências da página e estado em memória                            */
/* ------------------------------------------------------------------ */
const form = document.getElementById("form-roteiro");
const formHeroRapido = document.getElementById("form-hero-rapido");
const heroDestinoInput = document.getElementById("hero-destino");
const botao = document.getElementById("botao-gerar");
const botaoExemplo = document.getElementById("botao-exemplo");
const botaoHeroDemo = document.getElementById("botao-hero-demo");
const botaoVazioExemplo = document.getElementById("botao-vazio-exemplo");
const cartoesDestino = Array.from(document.querySelectorAll(".card-destino"));
const atalhosRapidos = Array.from(document.querySelectorAll(".chip-atalho"));
const toggleTema = document.getElementById("toggle-tema");
const textoBotao = botao.querySelector(".botao-texto");
const caixaErro = document.getElementById("erro");
const resultado = document.getElementById("resultado");
const observacoes = document.getElementById("observacoes");
const contadorObs = document.getElementById("contador-obs");
const toggleObservacoes = document.getElementById("toggle-observacoes");
const caixaObservacoes = document.getElementById("caixa-observacoes");
const sliderOrcamento = document.getElementById("slider-orcamento");
const resumoDiaria = document.getElementById("resumo-diaria");
const barraRecentes = document.getElementById("barra-recentes");
const listaRecentes = document.getElementById("lista-recentes");
const toastEl = document.getElementById("toast");

let emAndamento = false;
let ultimoRoteiro = null;
let atividadesExcluidas = new Set();
let bagagemMarcada = new Set();
let bagagemExtra = [];
let timerToast = null;
const cacheExemplos = new Map();

function mostrarToast(mensagem) {
  if (!toastEl) return;
  if (timerToast) clearTimeout(timerToast);
  toastEl.textContent = mensagem;
  toastEl.hidden = false;
  timerToast = setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

observacoes.addEventListener("input", () => {
  contadorObs.textContent = `${observacoes.value.length}/300`;
});

function definirObservacoesAbertas(aberta) {
  if (!toggleObservacoes || !caixaObservacoes) return;
  caixaObservacoes.hidden = !aberta;
  toggleObservacoes.setAttribute("aria-expanded", String(aberta));
  const rotulo = toggleObservacoes.querySelector("span");
  if (rotulo) {
    rotulo.textContent = aberta ? "Ocultar observações opcionais" : "Adicionar observações opcionais";
  }
}

if (toggleObservacoes && caixaObservacoes) {
  toggleObservacoes.addEventListener("click", () => {
    const abrir = caixaObservacoes.hidden;
    definirObservacoesAbertas(abrir);
    if (abrir) observacoes.focus();
  });
}

function sincronizarBotoesLimpar() {
  for (const btn of document.querySelectorAll(".btn-limpar-campo")) {
    const campo = document.getElementById(btn.dataset.limpar || "");
    if (campo) {
      btn.hidden = campo.value.trim().length === 0;
    }
  }
}

for (const btn of document.querySelectorAll(".btn-limpar-campo")) {
  const campo = document.getElementById(btn.dataset.limpar || "");
  if (!campo) continue;
  campo.addEventListener("input", sincronizarBotoesLimpar);
  btn.addEventListener("click", () => {
    campo.value = "";
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.focus();
  });
}

for (const btn of document.querySelectorAll(".btn-stepper")) {
  btn.addEventListener("click", () => {
    const campo = document.getElementById(btn.dataset.stepper || "");
    if (!campo) return;
    const passo = Number(btn.dataset.passo) || 1;
    const min = Number(campo.min) || 1;
    const max = Number(campo.max) || 99;
    const atual = Number(campo.value) || min;
    const proximo = Math.min(max, Math.max(min, atual + passo));
    campo.value = String(proximo);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function sincronizarSliderOrcamento(valor) {
  if (!sliderOrcamento) return;
  const num = Number(valor);
  if (!Number.isFinite(num)) return;
  const min = Number(sliderOrcamento.min) || 500;
  const max = Number(sliderOrcamento.max) || 20000;
  sliderOrcamento.value = String(Math.min(max, Math.max(min, Math.round(num))));
}

function sincronizarChipsAtivos() {
  const valOrc = Number(document.getElementById("orcamento_brl")?.value || 0);
  for (const chip of document.querySelectorAll("[data-orcamento-rapido]")) {
    const ativo = Number(chip.dataset.orcamentoRapido) === valOrc;
    chip.setAttribute("aria-pressed", String(ativo));
  }

  const valEpoca = (document.getElementById("epoca")?.value || "").trim().toLowerCase();
  for (const chip of document.querySelectorAll("[data-epoca-rapida]")) {
    const alvo = (chip.dataset.epocaRapida || "").toLowerCase();
    const ativo = Boolean(alvo && valEpoca && (valEpoca === alvo || valEpoca.includes(alvo)));
    chip.setAttribute("aria-pressed", String(ativo));
  }

  const valDestino = (document.getElementById("destino")?.value || "").trim().toLowerCase();
  for (const atalho of atalhosRapidos) {
    const chave = (atalho.dataset.exemploChave || "").toLowerCase();
    const ativo = Boolean(chave && valDestino.includes(chave));
    atalho.setAttribute("aria-pressed", String(ativo));
  }
}

const inputOrcamento = document.getElementById("orcamento_brl");
if (inputOrcamento) {
  inputOrcamento.addEventListener("input", () => {
    sincronizarSliderOrcamento(inputOrcamento.value);
    sincronizarChipsAtivos();
  });
}
if (sliderOrcamento && inputOrcamento) {
  sliderOrcamento.addEventListener("input", () => {
    inputOrcamento.value = sliderOrcamento.value;
    inputOrcamento.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

for (const chip of document.querySelectorAll("[data-orcamento-rapido]")) {
  chip.addEventListener("click", () => {
    if (!inputOrcamento) return;
    inputOrcamento.value = chip.dataset.orcamentoRapido || "3600";
    inputOrcamento.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

for (const chip of document.querySelectorAll("[data-epoca-rapida]")) {
  chip.addEventListener("click", () => {
    const epocaInput = document.getElementById("epoca");
    if (!epocaInput) return;
    epocaInput.value = chip.dataset.epocaRapida || "";
    epocaInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

for (const idSync of ["destino", "epoca"]) {
  const elCampo = document.getElementById(idSync);
  if (elCampo) elCampo.addEventListener("input", sincronizarChipsAtivos);
}

/* ------------------------------------------------------------------ */
/* Proteção contra sobreposição do teclado virtual no celular           */
/* ------------------------------------------------------------------ */
function configurarTecladoMovel() {
  document.addEventListener("focusin", (evento) => {
    const alvo = evento.target;
    if (alvo instanceof HTMLInputElement || alvo instanceof HTMLTextAreaElement) {
      if (alvo.type !== "checkbox" && alvo.type !== "radio") {
        document.body.classList.add("teclado-aberto");
        setTimeout(() => {
          alvo.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 180);
      }
    }
  });

  document.addEventListener("focusout", () => {
    setTimeout(() => {
      const ativo = document.activeElement;
      const digitando =
        (ativo instanceof HTMLInputElement && ativo.type !== "checkbox" && ativo.type !== "radio") ||
        ativo instanceof HTMLTextAreaElement;
      if (!digitando) {
        document.body.classList.remove("teclado-aberto");
      }
    }, 120);
  });

  if (window.visualViewport) {
    const alturaBase = window.innerHeight;
    window.visualViewport.addEventListener("resize", () => {
      const encolheu = alturaBase - window.visualViewport.height > 140;
      document.body.classList.toggle("teclado-aberto", encolheu);
    });
  }
}
configurarTecladoMovel();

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

function aplicarTema(tema) {
  if (tema === "dark" || tema === "light") {
    document.documentElement.setAttribute("data-tema", tema);
  }
  if (toggleTema) {
    toggleTema.setAttribute("aria-checked", String(temaEscuroAtivo()));
  }
}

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

/* ------------------------------------------------------------------ */
/* Indicador visual de validação nos campos                             */
/* ------------------------------------------------------------------ */
function campoEstaValido(input) {
  const valor = input.value.trim();
  if (input.id === "destino" || input.id === "epoca") return valor.length >= 2;
  const num = Number(valor);
  if (input.id === "dias") return Number.isInteger(num) && num >= 1 && num <= 14;
  if (input.id === "viajantes") return Number.isInteger(num) && num >= 1 && num <= 10;
  if (input.id === "orcamento_brl") return Number.isFinite(num) && num >= 100 && num <= 1_000_000;
  return false;
}

function atualizarChecksDosCampos() {
  for (const id of ["destino", "dias", "viajantes", "orcamento_brl", "epoca"]) {
    const input = document.getElementById(id);
    if (!input) continue;
    const grupo = input.closest(".campo-mindora");
    if (!grupo) continue;
    if (campoEstaValido(input)) {
      input.removeAttribute("aria-invalid");
      grupo.setAttribute("data-valido", "true");
    } else {
      grupo.removeAttribute("data-valido");
    }
  }
}

for (const id of ["destino", "dias", "viajantes", "orcamento_brl", "epoca"]) {
  const input = document.getElementById(id);
  if (input) {
    const marcarTocado = () => {
      const grupo = input.closest(".campo-mindora");
      if (grupo) grupo.setAttribute("data-tocado", "true");
      atualizarChecksDosCampos();
    };
    input.addEventListener("input", marcarTocado);
    input.addEventListener("blur", marcarTocado);
  }
}

if (formHeroRapido && heroDestinoInput) {
  formHeroRapido.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const valor = heroDestinoInput.value.trim();
    const campoDestino = document.getElementById("destino");
    const campoEpoca = document.getElementById("epoca");
    const secaoPlanejador = document.getElementById("planejador");
    if (campoDestino && valor) {
      campoDestino.value = valor;
      campoDestino.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (secaoPlanejador) {
      secaoPlanejador.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setTimeout(() => {
      if (valor && campoEpoca) campoEpoca.focus();
      else if (campoDestino) campoDestino.focus();
    }, 280);
  });
}

/* ------------------------------------------------------------------ */
/* Componente Accordion (SVG rotativo em CSS, sem trocar glifo)         */
/* ------------------------------------------------------------------ */
for (const item of document.querySelectorAll(".acordeao-item")) {
  const gatilho = item.querySelector(".acordeao-gatilho");
  const corpo = item.querySelector(".acordeao-corpo");
  if (!gatilho || !corpo) continue;

  gatilho.addEventListener("click", () => {
    const aberto = item.getAttribute("data-aberto") === "true";
    const novoEstado = !aberto;
    item.setAttribute("data-aberto", String(novoEstado));
    gatilho.setAttribute("aria-expanded", String(novoEstado));
    corpo.hidden = !novoEstado;
  });
}

/* ------------------------------------------------------------------ */
/* Resumo em tempo real por pessoa/dia                                  */
/* ------------------------------------------------------------------ */
function atualizarResumoDiaria() {
  if (!resumoDiaria) return;
  const dias = Number(document.getElementById("dias").value);
  const viajantes = Number(document.getElementById("viajantes").value);
  const orcamento = Number(document.getElementById("orcamento_brl").value);

  if (dias >= 1 && viajantes >= 1 && orcamento >= 100) {
    const porPessoaDia = orcamento / (dias * viajantes);
    const avisoBaixo = porPessoaDia < 80 ? " (orçamento apertado)" : "";
    resumoDiaria.textContent = `Equivale a ${brl(porPessoaDia)} por pessoa/dia${avisoBaixo}`;
  } else {
    resumoDiaria.textContent = "Informe dias, viajantes e orçamento para ver a média diária";
  }
}

for (const id of ["dias", "viajantes", "orcamento_brl"]) {
  document.getElementById(id).addEventListener("input", atualizarResumoDiaria);
}
atualizarResumoDiaria();
atualizarChecksDosCampos();

/* ------------------------------------------------------------------ */
/* Preenchimento do formulário                                          */
/* ------------------------------------------------------------------ */
function preencherFormulario(pedido) {
  document.getElementById("destino").value = pedido.destino || "";
  document.getElementById("dias").value = String(pedido.dias || 3);
  document.getElementById("viajantes").value = String(pedido.viajantes || 2);
  document.getElementById("orcamento_brl").value = String(pedido.orcamento_brl || 3000);
  document.getElementById("epoca").value = pedido.epoca || "";
  observacoes.value = pedido.observacoes || "";
  contadorObs.textContent = `${observacoes.value.length}/300`;
  definirObservacoesAbertas(observacoes.value.trim().length > 0);
  sincronizarSliderOrcamento(pedido.orcamento_brl || 3000);
  sincronizarBotoesLimpar();

  const escolhidos = new Set(pedido.interesses || []);
  for (const check of form.querySelectorAll('input[name="interesses"]')) {
    check.checked = escolhidos.has(check.value);
  }
  for (const radio of form.querySelectorAll('input[name="ritmo"]')) {
    radio.checked = radio.value === (pedido.ritmo || "moderado");
  }
  atualizarResumoDiaria();
  atualizarChecksDosCampos();
  sincronizarChipsAtivos();
}

/* ------------------------------------------------------------------ */
/* Persistência versionada (v2) e conversão automática de v1            */
/* ------------------------------------------------------------------ */
function pacoteEhValido(pacote) {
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

function normalizarPacoteParaV2(brutoObj) {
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

function assinaturaHistorico(pedido) {
  return `${String(pedido.destino || "").toLowerCase().trim()}|${pedido.dias}|${Math.round(Number(pedido.orcamento_brl) || 0)}`;
}

function lerHistoricoSalvo() {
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

function atualizarBarraRecentes() {
  if (!barraRecentes || !listaRecentes) return;
  const historico = lerHistoricoSalvo();
  if (!historico.length) {
    barraRecentes.hidden = true;
    listaRecentes.replaceChildren();
    return;
  }

  const chaveAtual = ultimoRoteiro ? assinaturaHistorico(ultimoRoteiro.pedido) : "";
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
      if (emAndamento) return;
      ultimoRoteiro = { pedido: item.pedido, dados: item.dados };
      atividadesExcluidas = new Set(item.atividadesExcluidas);
      bagagemMarcada = new Set(item.bagagemMarcada);
      bagagemExtra = [...item.bagagemExtra];
      preencherFormulario(item.pedido);
      salvarNoNavegador();
      renderizarResultado(item.pedido, item.dados);
      mostrarToast(`Roteiro de ${nomeCurto} carregado`);
    });
    return btn;
  });

  listaRecentes.replaceChildren(...botoes);
  barraRecentes.hidden = false;
}

function salvarNoNavegador() {
  if (!ultimoRoteiro) return;
  const registro = {
    versao: VERSAO_ESTADO,
    salvoEm: Date.now(),
    pedido: ultimoRoteiro.pedido,
    dados: ultimoRoteiro.dados,
    atividadesExcluidas: Array.from(atividadesExcluidas),
    bagagemMarcada: Array.from(bagagemMarcada),
    bagagemExtra: [...bagagemExtra],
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
  atualizarBarraRecentes();
}

function limparDoNavegador() {
  ultimoRoteiro = null;
  atividadesExcluidas = new Set();
  bagagemMarcada = new Set();
  bagagemExtra = [];
  try {
    localStorage.removeItem(CHAVE_STORAGE);
    localStorage.removeItem(CHAVE_LEGADA_V1);
  } catch {
    /* ignora */
  }
  atualizarBarraRecentes();
}

function restaurarDoNavegador() {
  try {
    const atual = localStorage.getItem(CHAVE_STORAGE);
    let migrado = null;

    if (atual) {
      const lido = JSON.parse(atual);
      if (lido && lido.versao === VERSAO_ESTADO) {
        migrado = normalizarPacoteParaV2(lido);
      } else {
        migrado = normalizarPacoteParaV2(lido);
      }
    } else {
      const legado = localStorage.getItem(CHAVE_LEGADA_V1);
      if (legado) {
        migrado = normalizarPacoteParaV2(JSON.parse(legado));
        localStorage.removeItem(CHAVE_LEGADA_V1);
      }
    }

    if (!migrado) {
      atualizarBarraRecentes();
      return;
    }
    ultimoRoteiro = { pedido: migrado.pedido, dados: migrado.dados };
    atividadesExcluidas = new Set(migrado.atividadesExcluidas);
    bagagemMarcada = new Set(migrado.bagagemMarcada);
    bagagemExtra = [...migrado.bagagemExtra];
    salvarNoNavegador();
    preencherFormulario(migrado.pedido);
    renderizarResultado(migrado.pedido, migrado.dados, { rolar: false });
  } catch {
    /* dados corrompidos de versões antigas são descartados com segurança */
    limparDoNavegador();
  }
}

/* ------------------------------------------------------------------ */
/* Bloqueio global de concorrência + Skeleton UI                        */
/* ------------------------------------------------------------------ */
function definirOcupado(ocupado, modo = "ia") {
  emAndamento = ocupado;
  botao.disabled = ocupado;
  if (botaoExemplo) botaoExemplo.disabled = ocupado;
  if (botaoHeroDemo) botaoHeroDemo.disabled = ocupado;
  for (const card of cartoesDestino) {
    card.disabled = ocupado;
  }
  for (const atalho of atalhosRapidos) {
    atalho.disabled = ocupado;
  }

  const gerandoIA = ocupado && modo === "ia";
  botao.setAttribute("aria-busy", String(gerandoIA));
  resultado.setAttribute("aria-busy", String(ocupado));
  textoBotao.textContent = gerandoIA ? "Gerando roteiro..." : "Gerar roteiro com IA";
}

function renderizarEsqueleto(diasPedidos = 3, mensagemStatus = "Montando seu roteiro dia a dia e conferindo o orçamento...") {
  const qtdDias = Math.min(Math.max(Number(diasPedidos) || 3, 1), 3);
  const blocos = [
    el("article", { classe: "cartao", attrs: { "aria-hidden": "true" } }, [
      el("p", { classe: "esqueleto-status", texto: mensagemStatus }),
      el("div", { classe: "esqueleto-linha esqueleto-titulo" }),
      el("div", { classe: "esqueleto-linha esqueleto-subtitulo" }),
      el("div", { classe: "esqueleto-linha esqueleto-curta" }),
    ]),
    el("article", { classe: "cartao", attrs: { "aria-hidden": "true" } }, [
      el("div", { classe: "esqueleto-linha esqueleto-curta" }),
      el("div", { classe: "metricas" }, [
        el("div", { classe: "esqueleto-caixa" }),
        el("div", { classe: "esqueleto-caixa" }),
        el("div", { classe: "esqueleto-caixa" }),
        el("div", { classe: "esqueleto-caixa" }),
      ]),
      el("div", { classe: "esqueleto-linha esqueleto-barra" }),
      el("div", { classe: "esqueleto-linha esqueleto-barra" }),
    ]),
  ];

  for (let i = 0; i < qtdDias; i += 1) {
    blocos.push(
      el("article", { classe: "cartao", attrs: { "aria-hidden": "true" } }, [
        el("div", { classe: "esqueleto-linha esqueleto-titulo" }),
        el("div", { classe: "esqueleto-linha esqueleto-subtitulo" }),
        el("div", { classe: "esqueleto-linha esqueleto-subtitulo" }),
      ])
    );
  }

  resultado.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Carregando roteiro" }),
    ...blocos
  );
  resultado.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderizarEstadoVazio() {
  const btnExemploVazio = el("button", {
    classe: "btn btn-banner-claro",
    texto: "Ver exemplo de Lisboa agora →",
    attrs: { type: "button", id: "botao-vazio-exemplo" },
  });
  btnExemploVazio.addEventListener("click", () => carregarRoteiroDeExemplo("lisboa"));

  resultado.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Resultado do Roteiro", attrs: { id: "titulo-resultado" } }),
    el("div", { classe: "banner-chamada", attrs: { id: "vazio" } }, [
      el("div", { classe: "banner-chamada-texto" }, [
        el("span", { classe: "badge-tag badge-banner", texto: "Seu Roteiro Sob Medida" }),
        el("h3", { classe: "titulo-banner", texto: "Pronto para Decolar?" }),
        el("p", {
          texto: "Preencha os campos acima ou carregue um roteiro completo agora para explorar a programação dia a dia, o painel de orçamento e a lista de bagagem.",
        }),
        el("div", { classe: "banner-chamada-acoes" }, [btnExemploVazio]),
      ]),
    ])
  );
}

/* ------------------------------------------------------------------ */
/* Roteiros de exemplo com cache instantâneo                            */
/* ------------------------------------------------------------------ */
function normalizarChaveExemplo(texto) {
  const limpo = String(texto || "lisboa").toLowerCase();
  if (limpo.includes("chapada")) return "chapada";
  if (limpo.includes("gramado") || limpo.includes("canela")) return "gramado";
  return "lisboa";
}

function aplicarPacoteExemplo(pacote) {
  atividadesExcluidas = new Set();
  bagagemMarcada = new Set();
  bagagemExtra = [];
  ultimoRoteiro = { pedido: pacote.pedido, dados: pacote.dados };
  preencherFormulario(pacote.pedido);
  salvarNoNavegador();
  renderizarResultado(pacote.pedido, pacote.dados);
}

async function carregarRoteiroDeExemplo(destinoPreferido = "") {
  if (emAndamento) return;
  esconderErro();
  limparMarcacoesDeErro();

  const consulta = destinoPreferido || document.getElementById("destino").value || "lisboa";
  const chave = normalizarChaveExemplo(consulta);

  if (cacheExemplos.has(chave)) {
    aplicarPacoteExemplo(cacheExemplos.get(chave));
    return;
  }

  definirOcupado(true, "exemplo");
  try {
    const resposta = await fetch(`/api/exemplo?destino=${encodeURIComponent(chave)}`);
    if (!resposta.ok) {
      mostrarErro("Não foi possível carregar o roteiro de exemplo agora.");
      return;
    }
    const pacote = await resposta.json();
    if (pacoteEhValido(pacote)) {
      cacheExemplos.set(chave, pacote);
      aplicarPacoteExemplo(pacote);
    } else {
      mostrarErro("Não foi possível carregar o roteiro de exemplo agora.");
    }
  } catch {
    mostrarErro("Falha de conexão ao carregar o roteiro de exemplo.");
  } finally {
    definirOcupado(false);
  }
}

if (botaoExemplo) {
  botaoExemplo.addEventListener("click", () => carregarRoteiroDeExemplo());
}
if (botaoHeroDemo) {
  botaoHeroDemo.addEventListener("click", () => carregarRoteiroDeExemplo("lisboa"));
}
if (botaoVazioExemplo) {
  botaoVazioExemplo.addEventListener("click", () => carregarRoteiroDeExemplo("lisboa"));
}
for (const atalho of atalhosRapidos) {
  atalho.addEventListener("click", () => {
    carregarRoteiroDeExemplo(atalho.dataset.exemploChave || "lisboa");
  });
}

for (const card of cartoesDestino) {
  card.addEventListener("click", () => {
    if (emAndamento) return;
    const d = card.dataset;
    preencherFormulario({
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

/* ------------------------------------------------------------------ */
/* Leitura, validação e chave de idempotência                           */
/* ------------------------------------------------------------------ */
function lerFormulario() {
  const dados = new FormData(form);
  return {
    destino: String(dados.get("destino") || "").trim(),
    dias: Number(dados.get("dias")),
    viajantes: Number(dados.get("viajantes")),
    orcamento_brl: Number(dados.get("orcamento_brl")),
    epoca: String(dados.get("epoca") || "").trim(),
    interesses: dados.getAll("interesses").map(String),
    ritmo: String(dados.get("ritmo") || ""),
    observacoes: String(dados.get("observacoes") || "").trim(),
  };
}

function gerarChaveIdempotencia(pedido) {
  const janelaMinuto = Math.floor(Date.now() / 60_000);
  const texto = `${janelaMinuto}:${JSON.stringify(pedido)}`;
  let hash = 2166136261;
  for (let i = 0; i < texto.length; i += 1) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `idem-${janelaMinuto}-${(hash >>> 0).toString(16)}`;
}

function limparMarcacoesDeErro() {
  for (const item of form.querySelectorAll("[aria-invalid]")) {
    item.removeAttribute("aria-invalid");
  }
}

function marcarCampo(nome) {
  const alvo = document.getElementById(nome);
  if (alvo) {
    alvo.setAttribute("aria-invalid", "true");
    const grupo = alvo.closest(".campo-mindora");
    if (grupo) grupo.removeAttribute("data-valido");
  }
  return alvo;
}

function validarNoNavegador(pedido) {
  const erros = [];
  const checar = (condicao, campo, mensagem) => {
    if (!condicao) erros.push({ campo, mensagem });
  };
  checar(pedido.destino.length >= 2, "destino", "Informe o destino (mínimo 2 caracteres).");
  checar(Number.isInteger(pedido.dias) && pedido.dias >= 1 && pedido.dias <= 14, "dias", "Dias: um número inteiro de 1 a 14.");
  checar(Number.isInteger(pedido.viajantes) && pedido.viajantes >= 1 && pedido.viajantes <= 10, "viajantes", "Viajantes: um número inteiro de 1 a 10.");
  checar(Number.isFinite(pedido.orcamento_brl) && pedido.orcamento_brl >= 100 && pedido.orcamento_brl <= 1_000_000, "orcamento_brl", "Orçamento: entre R$ 100 e R$ 1.000.000.");
  checar(pedido.epoca.length >= 2, "epoca", "Informe a época da viagem.");
  checar(pedido.interesses.length >= 1, "interesses", "Escolha pelo menos um interesse.");
  checar(Boolean(pedido.ritmo), "ritmo", "Escolha o ritmo.");
  return erros;
}

/* ------------------------------------------------------------------ */
/* Mensagens de erro amigáveis (nunca expõe códigos ou chaves cruas)    */
/* ------------------------------------------------------------------ */
const NOMES_CAMPOS = {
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

function mostrarErro(mensagem, itens = []) {
  caixaErro.replaceChildren(el("p", { texto: mensagem }));
  if (itens.length) {
    caixaErro.append(el("ul", {}, itens.map((t) => el("li", { texto: t }))));
  }
  caixaErro.hidden = false;
  caixaErro.focus();
}

function esconderErro() {
  caixaErro.hidden = true;
  caixaErro.replaceChildren();
}

function errosDeCampo(erros) {
  return erros.map(({ campo, mensagem }) => {
    if (NOMES_CAMPOS[campo]) marcarCampo(campo);
    const rotulo = NOMES_CAMPOS[campo] || "Formulário";
    const textoSeguro = typeof mensagem === "string" && mensagem.length < 120 ? mensagem : "valor inválido";
    return `${rotulo}: ${textoSeguro}`;
  });
}

async function tratarRespostaDeErro(resposta) {
  let corpo = {};
  try {
    corpo = await resposta.json();
  } catch {
    /* resposta sem JSON */
  }

  if (resposta.status === 422) {
    const erros = Array.isArray(corpo.erros) ? corpo.erros : [];
    mostrarErro("Alguns campos precisam de revisão:", errosDeCampo(erros));
  } else if (resposta.status === 429) {
    const segundos = Number(resposta.headers.get("Retry-After"));
    const espera = Number.isFinite(segundos) && segundos > 0
      ? ` Tente novamente em cerca de ${Math.ceil(segundos / 60)} minuto(s).`
      : " Aguarde alguns minutos e tente novamente.";
    const base = typeof corpo.detail === "string" && corpo.detail.includes("hoje")
      ? "O site atingiu o limite diário de roteiros gratuitos."
      : "Você fez muitos pedidos em pouco tempo.";
    mostrarErro(base + espera);
  } else if (resposta.status === 503) {
    mostrarErro(
      "A geração personalizada está indisponível neste instante. Toque em “Ver roteiro de exemplo” acima para explorar um roteiro completo."
    );
  } else if (resposta.status === 413) {
    mostrarErro("O texto enviado é longo demais. Encurte o campo de observações e tente novamente.");
  } else {
    mostrarErro("Não foi possível gerar o roteiro agora. Aguarde alguns instantes e tente novamente.");
  }
}

/* ------------------------------------------------------------------ */
/* Envio do formulário                                                  */
/* ------------------------------------------------------------------ */
form.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  if (emAndamento) return;

  esconderErro();
  limparMarcacoesDeErro();

  const pedido = lerFormulario();
  const errosLocais = validarNoNavegador(pedido);
  if (errosLocais.length) {
    const textos = errosLocais.map(({ campo, mensagem }) => {
      marcarCampo(campo);
      return mensagem;
    });
    mostrarErro("Revise os campos destacados:", textos);
    return;
  }

  const backupAnterior = ultimoRoteiro;
  definirOcupado(true, "ia");
  renderizarEsqueleto(pedido.dias);

  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  try {
    const resposta = await fetch("/api/roteiro", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": gerarChaveIdempotencia(pedido),
      },
      body: JSON.stringify(pedido),
      signal: controle.signal,
    });
    if (!resposta.ok) {
      if (backupAnterior) {
        renderizarResultado(backupAnterior.pedido, backupAnterior.dados, { rolar: false });
      } else {
        renderizarEstadoVazio();
      }
      await tratarRespostaDeErro(resposta);
      return;
    }
    const dados = await resposta.json();
    atividadesExcluidas = new Set();
    bagagemMarcada = new Set();
    bagagemExtra = [];
    ultimoRoteiro = { pedido, dados };
    salvarNoNavegador();
    renderizarResultado(pedido, dados);
    mostrarToast("Roteiro gerado e orçamento auditado!");
  } catch (erro) {
    if (backupAnterior) {
      renderizarResultado(backupAnterior.pedido, backupAnterior.dados, { rolar: false });
    } else {
      renderizarEstadoVazio();
    }
    if (erro && erro.name === "AbortError") {
      mostrarErro("A geração demorou além do esperado. Tente novamente ou escolha menos dias.");
    } else {
      mostrarErro("Sem conexão com o servidor. Verifique sua internet e tente novamente.");
    }
  } finally {
    clearTimeout(temporizador);
    definirOcupado(false);
  }
});

/* ------------------------------------------------------------------ */
/* Simulador de orçamento no navegador                                  */
/* ------------------------------------------------------------------ */
function calcularOrcamentoAtivo(pedido, roteiro) {
  const categorias = { hospedagem: 0, passeio: 0, refeicao: 0, transporte: 0 };
  for (const dia of roteiro.dias) {
    categorias.hospedagem += Number(dia.hospedagem_brl) || 0;
    dia.atividades.forEach((a, idx) => {
      const chave = `${dia.numero}-${idx}`;
      if (!atividadesExcluidas.has(chave)) {
        categorias[a.categoria] = (categorias[a.categoria] || 0) + (Number(a.custo_brl) || 0);
      }
    });
  }
  const total = Object.values(categorias).reduce((s, v) => s + v, 0);
  const pessoasDia = (Number(pedido.viajantes) || 1) * (roteiro.dias.length || 1);
  return {
    orcamento_brl: pedido.orcamento_brl,
    total_brl: total,
    diferenca_brl: pedido.orcamento_brl - total,
    percentual_usado: Math.round((total / pedido.orcamento_brl) * 1000) / 10,
    por_pessoa_dia_brl: total / pessoasDia,
    por_categoria: categorias,
    dentro_do_orcamento: total <= pedido.orcamento_brl,
  };
}

function subtotalDoDia(dia) {
  let soma = Number(dia.hospedagem_brl) || 0;
  dia.atividades.forEach((a, idx) => {
    if (!atividadesExcluidas.has(`${dia.numero}-${idx}`)) {
      soma += Number(a.custo_brl) || 0;
    }
  });
  return soma;
}

/* ------------------------------------------------------------------ */
/* Renderização do resultado (100% textContent)                         */
/* ------------------------------------------------------------------ */
function rotuloTelemetria(dados) {
  const tempo = Number(dados.tempo_s) || 0;
  if (tempo <= 0) return "Roteiro de inspiração";
  return `Pronto em ${tempo.toLocaleString("pt-BR")}s`;
}

function urlGoogleMaps(nomeAtividade, destino) {
  const busca = `${nomeAtividade} ${destino || ""}`.trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(busca)}`;
}

function renderizarResultado(pedido, dados, opcoes = { rolar: true }) {
  const { roteiro, avisos = [], checklist_bagagem: bagagem = [] } = dados;
  const blocos = [];

  const botaoCompartilhar = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Compartilhar",
    attrs: { type: "button" },
  });
  botaoCompartilhar.addEventListener("click", async () => {
    if (!ultimoRoteiro || botaoCompartilhar.disabled) return;
    botaoCompartilhar.disabled = true;
    const textoMd = gerarMarkdown(ultimoRoteiro);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: `Roteiro: ${roteiro.destino}`,
          text: textoMd,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(textoMd);
        botaoCompartilhar.textContent = "Copiado";
        mostrarToast("Roteiro copiado para compartilhar");
      }
    } catch (erro) {
      if (!erro || erro.name !== "AbortError") {
        botaoCompartilhar.textContent = "Indisponível";
      }
    } finally {
      setTimeout(() => {
        botaoCompartilhar.textContent = "Compartilhar";
        botaoCompartilhar.disabled = false;
      }, 1600);
    }
  });

  const menuMais = el("details", { classe: "menu-mais" }, [
    el("summary", { classe: "btn btn-contorno btn-pequeno", texto: "Mais ▾" }),
    el("div", { classe: "menu-mais-lista" }, [
      el("button", { classe: "menu-mais-item", texto: "Imprimir / PDF", attrs: { type: "button", "data-acao-mais": "imprimir" } }),
      el("button", { classe: "menu-mais-item", texto: "Copiar texto", attrs: { type: "button", "data-acao-mais": "copiar" } }),
      el("button", { classe: "menu-mais-item perigo", texto: "Limpar roteiro", attrs: { type: "button", "data-acao-mais": "limpar" } }),
    ]),
  ]);

  const btnMaisImprimir = menuMais.querySelector('[data-acao-mais="imprimir"]');
  const btnMaisCopiar = menuMais.querySelector('[data-acao-mais="copiar"]');
  const btnMaisLimpar = menuMais.querySelector('[data-acao-mais="limpar"]');

  btnMaisImprimir.addEventListener("click", () => {
    menuMais.open = false;
    window.print();
  });

  btnMaisCopiar.addEventListener("click", async () => {
    menuMais.open = false;
    if (!ultimoRoteiro || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(gerarMarkdown(ultimoRoteiro));
      mostrarToast("Texto do roteiro copiado!");
    } catch {
      mostrarToast("Não foi possível copiar agora");
    }
  });

  btnMaisLimpar.addEventListener("click", () => {
    menuMais.open = false;
    limparDoNavegador();
    renderizarEstadoVazio();
    mostrarToast("Visualização do roteiro limpa");
  });

  const botaoEditar = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Editar viagem",
    attrs: { type: "button" },
  });
  botaoEditar.addEventListener("click", () => {
    const destinoInput = document.getElementById("destino");
    const secaoForm = document.getElementById("planejador");
    if (secaoForm) secaoForm.scrollIntoView({ behavior: "smooth", block: "start" });
    if (destinoInput) setTimeout(() => destinoInput.focus(), 250);
  });

  const botaoBaixar = el("button", {
    classe: "btn btn-escuro btn-pequeno",
    texto: "Baixar roteiro",
    attrs: { type: "button" },
  });
  botaoBaixar.addEventListener("click", baixarMarkdown);

  const totalOriginal = calcularOrcamentoTotalSemExclusoes(roteiro);
  const orcInicial = calcularOrcamentoAtivo(pedido, roteiro);

  const auditoria = el("details", { classe: "auditoria-servidor" }, [
    el("summary", { texto: "✓ Roteiro auditado pelo servidor · ver detalhes técnicos" }),
    el("ul", { classe: "auditoria-lista" }, [
      el("li", { texto: `✓ ${roteiro.dias.length} dia(s) validados` }),
      el("li", { texto: "✓ Totais e categorias recalculados em Python" }),
      el("li", { texto: orcInicial.dentro_do_orcamento ? "✓ Dentro do teto informado" : "⚠ Acima do orçamento informado" }),
      el("li", { texto: dados.corrigido ? "✓ Autocorreção aplicada pelo servidor" : "✓ Aprovado na primeira tentativa" }),
    ]),
  ]);

  blocos.push(
    el("article", { classe: "cartao" }, [
      el("div", { classe: "cabecalho-roteiro" }, [
        el("div", {}, [
          el("h2", { texto: `Roteiro: ${roteiro.destino}` }),
          el("p", { texto: `${pedido.dias} dia(s) · ${pedido.viajantes} viajante(s) · ritmo ${pedido.ritmo} · ${pedido.epoca}` }),
          el("div", { classe: "meta-telemetria" }, [
            el("span", { classe: "badge-tag badge-popular", texto: rotuloTelemetria(dados) }),
          ]),
        ]),
        el("div", { classe: "acoes-roteiro" }, [botaoBaixar, botaoCompartilhar, botaoEditar, menuMais]),
      ]),
      el("p", { texto: roteiro.resumo }),
      auditoria,
    ])
  );

  if (avisos.length) {
    blocos.push(
      el("div", { classe: "alerta alerta-aviso", attrs: { role: "status" } }, [
        el("p", { texto: "Atenção: o roteiro não passou em todas as verificações automáticas." }),
        el("ul", {}, avisos.map((a) => el("li", { texto: a }))),
      ])
    );
  }

  const containerOrcamento = el("div", { attrs: { id: "container-orcamento" } }, [
    painelOrcamento(orcInicial, totalOriginal),
  ]);
  blocos.push(containerOrcamento);

  if (roteiro.dias.length > 1) {
    blocos.push(criarFiltroDeDias(roteiro.dias));
  }

  const blocosDias = roteiro.dias.map((dia) =>
    cartaoDia(dia, roteiro.destino, () => {
      salvarNoNavegador();
      containerOrcamento.replaceChildren(painelOrcamento(calcularOrcamentoAtivo(pedido, roteiro), totalOriginal));
    })
  );
  blocos.push(el("section", { classe: "cartao cartao-dias", attrs: { "aria-label": "Programação dia a dia" } }, blocosDias));

  if (bagagem.length || bagagemExtra.length) {
    blocos.push(cartaoBagagem(bagagem));
  }

  if (Array.isArray(roteiro.dicas_gerais) && roteiro.dicas_gerais.length) {
    blocos.push(
      el("article", { classe: "cartao" }, [
        el("h3", { texto: "Dicas gerais" }),
        el("ul", { classe: "lista-dicas" }, roteiro.dicas_gerais.map((d) => el("li", { texto: d }))),
      ])
    );
  }

  resultado.replaceChildren(el("h2", { classe: "visualmente-oculto", texto: "Resultado" }), ...blocos);
  if (opcoes.rolar) {
    resultado.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function criarFiltroDeDias(dias) {
  const botoes = [];
  let todosRecolhidos = false;

  const selecionar = (alvoNumero) => {
    for (const b of botoes) {
      b.setAttribute("aria-pressed", String(b.dataset.dia === String(alvoNumero)));
    }
    for (const cartao of resultado.querySelectorAll("[data-cartao-dia]")) {
      const mostrar = alvoNumero === "todos" || cartao.getAttribute("data-cartao-dia") === String(alvoNumero);
      cartao.hidden = !mostrar;
    }
  };

  const btnTodos = el("button", {
    classe: "pilula-dia",
    texto: `Todos os dias (${dias.length})`,
    attrs: { type: "button", "aria-pressed": "true", "data-dia": "todos" },
  });
  btnTodos.addEventListener("click", () => selecionar("todos"));
  botoes.push(btnTodos);

  for (const dia of dias) {
    const btn = el("button", {
      classe: "pilula-dia",
      texto: `Dia ${dia.numero}`,
      attrs: { type: "button", "aria-pressed": "false", "data-dia": String(dia.numero) },
    });
    btn.addEventListener("click", () => selecionar(dia.numero));
    botoes.push(btn);
  }

  const btnRecolher = el("button", {
    classe: "btn-recolher-dias",
    texto: "Recolher dias",
    attrs: { type: "button", "aria-expanded": "true" },
  });
  btnRecolher.addEventListener("click", () => {
    todosRecolhidos = !todosRecolhidos;
    btnRecolher.setAttribute("aria-expanded", String(!todosRecolhidos));
    btnRecolher.textContent = todosRecolhidos ? "Expandir dias" : "Recolher dias";
    for (const cartao of resultado.querySelectorAll("[data-cartao-dia]")) {
      const corpo = cartao.querySelector(".dia-corpo");
      const gatilho = cartao.querySelector(".btn-toggle-dia");
      if (corpo) corpo.hidden = todosRecolhidos;
      if (gatilho) {
        gatilho.setAttribute("aria-expanded", String(!todosRecolhidos));
        gatilho.textContent = todosRecolhidos ? "Expandir" : "Recolher";
      }
    }
  });

  return el("nav", { classe: "filtro-dias", attrs: { "aria-label": "Filtrar por dia do roteiro" } }, [
    el("div", { classe: "filtro-dias-lista" }, botoes),
    btnRecolher,
  ]);
}

function metrica(rotulo, valor, classeValor = "") {
  return el("div", { classe: "metrica" }, [
    el("span", { classe: "metrica-rotulo", texto: rotulo }),
    el("span", { classe: `metrica-valor ${classeValor}`.trim(), texto: valor }),
  ]);
}

function calcularOrcamentoTotalSemExclusoes(roteiro) {
  let soma = 0;
  for (const dia of roteiro.dias || []) {
    soma += Number(dia.hospedagem_brl) || 0;
    for (const a of dia.atividades || []) {
      soma += Number(a.custo_brl) || 0;
    }
  }
  return soma;
}

function painelOrcamento(orc, totalOriginal = orc.total_brl) {
  const sobrou = orc.diferenca_brl >= 0;
  const usado = Math.max(0, orc.percentual_usado);
  const economia = Math.max(0, totalOriginal - orc.total_brl);

  const preenchimento = el("div", { classe: `uso-preenchimento${orc.dentro_do_orcamento ? "" : " estourou"}` });
  preenchimento.style.width = `${Math.min(usado, 100)}%`;

  const fatias = [];
  const legendaItens = Object.entries(ROTULOS_CATEGORIA).map(([chave, rotulo]) => {
    const valor = orc.por_categoria[chave] || 0;
    const fatia = orc.total_brl > 0 ? Math.round((valor / orc.total_brl) * 100) : 0;
    if (valor > 0 && orc.total_brl > 0) {
      const seg = el("div", {
        classe: `seg-fatia seg-${chave}`,
        attrs: { title: `${rotulo}: ${brl(valor)} (${fatia}%)` },
      });
      seg.style.width = `${(valor / orc.total_brl) * 100}%`;
      fatias.push(seg);
    }
    return el("li", { classe: "legenda-item" }, [
      el("span", { classe: "legenda-esq" }, [
        el("span", { classe: `legenda-ponto seg-${chave}`, attrs: { "aria-hidden": "true" } }),
        el("span", { texto: rotulo }),
      ]),
      el("span", { classe: "legenda-valor", texto: `${brl(valor)} · ${fatia}%` }),
    ]);
  });

  const notaSimulador = atividadesExcluidas.size > 0
    ? `Simulação ativa: ${atividadesExcluidas.size} atividade(s) desmarcada(s) do cálculo.`
    : "Dica: desmarque atividades nos dias abaixo para simular quanto você economiza no orçamento.";

  let seloEconomia = null;
  if (atividadesExcluidas.size > 0 && economia > 0) {
    seloEconomia = el("p", {
      classe: "selo-economia",
      texto: `✓ Você economizou ${brl(economia)} nesta simulação`,
    });
  }

  let botaoRestaurar = null;
  if (atividadesExcluidas.size > 0) {
    botaoRestaurar = el("button", {
      classe: "btn-restaurar-atividades",
      texto: "Restaurar todas as atividades",
      attrs: { type: "button" },
    });
    botaoRestaurar.addEventListener("click", () => {
      atividadesExcluidas = new Set();
      salvarNoNavegador();
      if (ultimoRoteiro) {
        renderizarResultado(ultimoRoteiro.pedido, ultimoRoteiro.dados, { rolar: false });
      }
    });
  }

  return el("article", { classe: "cartao", attrs: { "aria-labelledby": "titulo-orcamento" } }, [
    el("div", { classe: "orcamento-topo" }, [
      el("h3", { texto: "Painel de orçamento", attrs: { id: "titulo-orcamento" } }),
      botaoRestaurar,
    ]),
    el("p", { classe: "dica", texto: notaSimulador }),
    seloEconomia,
    el("div", { classe: "orcamento-destaque" }, [
      el("div", { classe: "orcamento-principal" }, [
        el("span", { classe: "orcamento-total-valor", texto: brl(orc.total_brl) }),
        el("span", { classe: "orcamento-teto-texto", texto: `de ${brl(orc.orcamento_brl)} planejados` }),
      ]),
      el("div", { classe: "orcamento-apoio" }, [
        el("span", {}, [
          document.createTextNode(sobrou ? "Sobra: " : "Acima: "),
          el("strong", { classe: sobrou ? "valor-ok" : "valor-alerta", texto: brl(Math.abs(orc.diferenca_brl)) }),
        ]),
        el("span", {}, [
          document.createTextNode("Por pessoa/dia: "),
          el("strong", { texto: brl(orc.por_pessoa_dia_brl) }),
        ]),
      ]),
    ]),
    el("div", { classe: "uso" }, [
      el("div", { classe: "barra-topo" }, [
        el("span", { texto: "Uso do orçamento" }),
        el("span", { texto: `${orc.percentual_usado.toLocaleString("pt-BR")}%` }),
      ]),
      el("div", {
        classe: "uso-trilho",
        attrs: { role: "progressbar", "aria-label": "Uso do orçamento", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.min(Math.round(usado), 100)) },
      }, [preenchimento]),
    ]),
    el("h4", { texto: "Distribuição por categoria" }),
    el("div", { classe: "barra-segmentada", attrs: { "aria-hidden": "true" } }, fatias),
    el("ul", { classe: "legenda-categorias" }, legendaItens),
    el("p", { classe: "nota-estimativa", texto: "Valores são estimativas geradas por IA (sem passagens de ida e volta). Confira preços reais antes de reservar." }),
  ].filter(Boolean));
}

function criarIconePeriodo(periodo) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("aria-hidden", "true");

  const caminho = document.createElementNS(ns, "path");
  caminho.setAttribute("fill", "none");
  caminho.setAttribute("stroke", "currentColor");
  caminho.setAttribute("stroke-width", "2");
  caminho.setAttribute("stroke-linecap", "round");
  caminho.setAttribute("stroke-linejoin", "round");

  if (periodo === "manha") {
    caminho.setAttribute("d", "M12 3v3M4.9 10.9l2.1 2.1M19.1 10.9l-2.1 2.1M3 18h18M7 18a5 5 0 0 1 10 0");
  } else if (periodo === "tarde") {
    caminho.setAttribute("d", "M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z");
  } else {
    caminho.setAttribute("d", "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z");
  }
  svg.appendChild(caminho);
  return el("span", { classe: "periodo-icone", attrs: { "aria-hidden": "true" } }, [svg]);
}

function cartaoDia(dia, destino, aoAlterarSimulacao) {
  const spanSubtotal = el("span", { classe: "dia-subtotal", texto: `Total do dia: ${brl(subtotalDoDia(dia))}` });

  const periodos = ["manha", "tarde", "noite"]
    .map((periodo) => {
      const itens = [];
      (dia.atividades || []).forEach((atividade, idx) => {
        if (atividade.periodo !== periodo) return;
        const chave = `${dia.numero}-${idx}`;
        itens.push(
          itemAtividade(atividade, destino, chave, () => {
            spanSubtotal.textContent = `Total do dia: ${brl(subtotalDoDia(dia))}`;
            if (aoAlterarSimulacao) aoAlterarSimulacao();
          })
        );
      });
      if (!itens.length) return null;
      return el("section", { classe: "periodo" }, [
        el("div", { classe: "periodo-cabecalho" }, [
          criarIconePeriodo(periodo),
          el("h4", { texto: ROTULOS_PERIODO[periodo] }),
        ]),
        el("ul", { classe: "atividades" }, itens),
      ]);
    })
    .filter(Boolean);

  const conteudoPeriodos = periodos.length
    ? [el("div", { classe: "dia-timeline" }, periodos)]
    : [el("p", { classe: "dica", texto: "Nenhuma atividade programada para este dia." })];

  const corpoDia = el("div", { classe: "dia-corpo" }, [
    ...conteudoPeriodos,
    dia.dica_do_dia ? el("p", { classe: "dica-dia", texto: `Dica do dia: ${dia.dica_do_dia}` }) : null,
  ].filter(Boolean));

  const btnToggleDia = el("button", {
    classe: "btn-toggle-dia",
    texto: "Recolher",
    attrs: { type: "button", "aria-expanded": "true", "aria-label": `Recolher ou expandir o Dia ${dia.numero}` },
  });
  btnToggleDia.addEventListener("click", () => {
    const ocultar = !corpoDia.hidden;
    corpoDia.hidden = ocultar;
    btnToggleDia.setAttribute("aria-expanded", String(!ocultar));
    btnToggleDia.textContent = ocultar ? "Expandir" : "Recolher";
  });

  return el("article", { classe: "dia-bloco", attrs: { "data-cartao-dia": String(dia.numero) } }, [
    el("div", { classe: "dia-cabecalho" }, [
      el("div", {}, [
        el("span", { classe: "dia-numero", texto: `Dia ${dia.numero}` }),
        el("h3", { texto: dia.titulo }),
      ]),
      el("div", { classe: "dia-totais" }, [
        el("span", { classe: "dia-hospedagem", texto: `Hospedagem: ${brl(dia.hospedagem_brl)}` }),
        spanSubtotal,
        btnToggleDia,
      ]),
    ]),
    corpoDia,
  ]);
}

function itemAtividade(atividade, destino, chave, aoMudar) {
  const ativa = !atividadesExcluidas.has(chave);
  const check = el("input", {
    classe: "atividade-check",
    attrs: { type: "checkbox", "aria-label": `Incluir ${atividade.nome} no orçamento` },
  });
  check.checked = ativa;

  const mostrarMapa = atividade.categoria === "passeio" || atividade.categoria === "refeicao";
  const linkMapa = mostrarMapa
    ? el("a", {
        classe: "link-mapa",
        texto: "Ver no mapa",
        attrs: {
          href: urlGoogleMaps(atividade.nome, destino),
          target: "_blank",
          rel: "noopener noreferrer",
          "aria-label": `Ver ${atividade.nome} no Google Maps`,
        },
      })
    : null;

  const li = el("li", { classe: `atividade${ativa ? "" : " desativada"}` }, [
    el("label", { classe: "atividade-check-label" }, [
      check,
      el("span", { classe: "atividade-nome", texto: atividade.nome }),
      el("span", { classe: `selo cat-${atividade.categoria}`, texto: ROTULO_SELO[atividade.categoria] || atividade.categoria }),
    ]),
    el("div", { classe: "atividade-direita" }, [
      linkMapa,
      el("span", { classe: "atividade-custo", texto: atividade.custo_brl > 0 ? brl(atividade.custo_brl) : "Grátis" }),
    ]),
    el("p", { classe: "atividade-descricao", texto: atividade.descricao }),
  ]);

  check.addEventListener("change", () => {
    if (check.checked) {
      atividadesExcluidas.delete(chave);
      li.classList.remove("desativada");
    } else {
      atividadesExcluidas.add(chave);
      li.classList.add("desativada");
    }
    if (aoMudar) aoMudar();
  });

  return li;
}

function obterListaCompletaBagagem(itensBase) {
  const vistos = new Set();
  const todos = [];
  for (const texto of itensBase || []) {
    const limpo = String(texto || "").trim();
    if (limpo && !vistos.has(limpo.toLowerCase())) {
      vistos.add(limpo.toLowerCase());
      todos.push({ texto: limpo, extra: false });
    }
  }
  for (const texto of bagagemExtra) {
    const limpo = String(texto || "").trim();
    if (limpo && !vistos.has(limpo.toLowerCase())) {
      vistos.add(limpo.toLowerCase());
      todos.push({ texto: limpo, extra: true });
    }
  }
  return todos;
}

function cartaoBagagem(itensBase) {
  const container = el("article", { classe: "cartao" });

  const renderizarConteudoBagagem = () => {
    const todos = obterListaCompletaBagagem(itensBase);
    const total = todos.length;
    const prontos = todos.filter((i) => bagagemMarcada.has(i.texto)).length;
    const pct = total > 0 ? Math.round((prontos / total) * 100) : 0;

    const seloProgresso = el("span", {
      classe: "badge-tag badge-premium",
      texto: `${prontos} de ${total} itens prontos (${pct}%)`,
    });

    const barraPreenchimento = el("div", { classe: "uso-preenchimento" });
    barraPreenchimento.style.width = `${pct}%`;

    const barraTrilho = el(
      "div",
      {
        classe: "uso-trilho bagagem-progresso",
        attrs: {
          role: "progressbar",
          "aria-label": "Progresso da mala",
          "aria-valuemin": "0",
          "aria-valuemax": "100",
          "aria-valuenow": String(pct),
        },
      },
      [barraPreenchimento]
    );

    const atualizarProgressoVisual = () => {
      const listaAtual = obterListaCompletaBagagem(itensBase);
      const qtdTotal = listaAtual.length;
      const qtdProntos = listaAtual.filter((i) => bagagemMarcada.has(i.texto)).length;
      const novoPct = qtdTotal > 0 ? Math.round((qtdProntos / qtdTotal) * 100) : 0;
      seloProgresso.textContent = `${qtdProntos} de ${qtdTotal} itens prontos (${novoPct}%)`;
      barraPreenchimento.style.width = `${novoPct}%`;
      barraTrilho.setAttribute("aria-valuenow", String(novoPct));
    };

    const listaUl = el(
      "ul",
      { classe: "grid-bagagem" },
      todos.map(({ texto, extra }) => {
        const input = el("input", { attrs: { type: "checkbox" } });
        input.checked = bagagemMarcada.has(texto);
        input.addEventListener("change", () => {
          if (input.checked) bagagemMarcada.add(texto);
          else bagagemMarcada.delete(texto);
          salvarNoNavegador();
          atualizarProgressoVisual();
        });

        let btnRemover = null;
        if (extra) {
          btnRemover = el("button", {
            classe: "btn-remover-bagagem",
            texto: "✕",
            attrs: { type: "button", "aria-label": `Remover ${texto} da mala`, title: "Remover item" },
          });
          btnRemover.addEventListener("click", () => {
            bagagemExtra = bagagemExtra.filter((x) => x !== texto);
            bagagemMarcada.delete(texto);
            salvarNoNavegador();
            renderizarConteudoBagagem();
          });
        }

        return el("li", { classe: "linha-bagagem" }, [
          el("label", { classe: "item-bagagem" }, [input, el("span", { texto })]),
          btnRemover,
        ]);
      })
    );

    const campoNovoItem = el("input", {
      classe: "campo-limpo",
      attrs: {
        type: "text",
        maxlength: "60",
        placeholder: "Adicionar item próprio na mala (ex.: adaptador, remédio)...",
        "aria-label": "Novo item para a mala",
      },
    });
    const btnAdicionar = el("button", {
      classe: "btn btn-contorno btn-pequeno",
      texto: "+ Adicionar item",
      attrs: { type: "button" },
    });

    const adicionarItemExtra = () => {
      const limpo = campoNovoItem.value.replace(/[<>]/g, "").trim();
      if (limpo.length < 2) return;
      const jaExiste = obterListaCompletaBagagem(itensBase).some(
        (i) => i.texto.toLowerCase() === limpo.toLowerCase()
      );
      if (jaExiste) {
        mostrarToast("Esse item já está na sua lista");
        return;
      }
      bagagemExtra.push(limpo);
      bagagemMarcada.add(limpo);
      salvarNoNavegador();
      renderizarConteudoBagagem();
      mostrarToast("Item adicionado à mala");
    };

    btnAdicionar.addEventListener("click", adicionarItemExtra);
    campoNovoItem.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        adicionarItemExtra();
      }
    });

    container.replaceChildren(
      el("div", { classe: "bagagem-topo" }, [
        el("h3", { texto: "O que levar na mala" }),
        seloProgresso,
      ]),
      el("p", { classe: "dica", texto: "Sugestões práticas para o clima da época escolhida e o estilo da sua viagem." }),
      barraTrilho,
      listaUl,
      el("div", { classe: "form-bagagem-extra" }, [
        el("div", { classe: "input-box" }, [campoNovoItem]),
        btnAdicionar,
      ])
    );
  };

  renderizarConteudoBagagem();
  return container;
}

/* ------------------------------------------------------------------ */
/* Download em Markdown                                                 */
/* ------------------------------------------------------------------ */
function gerarMarkdown({ pedido, dados }) {
  const { roteiro, avisos = [], checklist_bagagem: bagagem = [] } = dados;
  const orc = calcularOrcamentoAtivo(pedido, roteiro);
  const linhas = [
    `# Roteiro: ${roteiro.destino}`,
    "",
    `- **Dias:** ${pedido.dias} · **Viajantes:** ${pedido.viajantes} · **Ritmo:** ${pedido.ritmo} · **Época:** ${pedido.epoca}`,
    `- **Interesses:** ${pedido.interesses.join(", ")}`,
    "",
    roteiro.resumo,
    "",
    "> Os preços são estimativas geradas por IA e podem variar. O orçamento não inclui passagens de ida e volta.",
    "",
    "## Orçamento",
    "",
    "| Item | Valor |",
    "|---|---|",
    `| Orçamento informado | ${brl(orc.orcamento_brl)} |`,
    `| Total estimado | ${brl(orc.total_brl)} |`,
    `| Por pessoa/dia | ${brl(orc.por_pessoa_dia_brl)} |`,
    ...Object.entries(ROTULOS_CATEGORIA).map(([k, r]) => `| ${r} | ${brl(orc.por_categoria[k])} |`),
    "",
  ];
  if (avisos.length) {
    linhas.push("## Avisos", "", ...avisos.map((a) => `- ${a}`), "");
  }
  for (const dia of roteiro.dias) {
    linhas.push(
      `## Dia ${dia.numero} — ${dia.titulo}`,
      "",
      `*Hospedagem:* ${brl(dia.hospedagem_brl)} · *Total do dia:* ${brl(subtotalDoDia(dia))}`,
      ""
    );
    for (const periodo of ["manha", "tarde", "noite"]) {
      const atividades = dia.atividades.filter((a) => a.periodo === periodo);
      if (!atividades.length) continue;
      linhas.push(`### ${ROTULOS_PERIODO[periodo]}`, "");
      for (const a of atividades) {
        linhas.push(`- **${a.nome}** (${ROTULO_SELO[a.categoria]}, ${brl(a.custo_brl)}): ${a.descricao}`);
      }
      linhas.push("");
    }
    if (dia.dica_do_dia) linhas.push(`> Dica do dia: ${dia.dica_do_dia}`, "");
  }
  const todosItensBagagem = obterListaCompletaBagagem(bagagem);
  if (todosItensBagagem.length) {
    linhas.push(
      "## Checklist de bagagem",
      "",
      ...todosItensBagagem.map(({ texto }) => `- [${bagagemMarcada.has(texto) ? "x" : " "}] ${texto}`),
      ""
    );
  }
  if (Array.isArray(roteiro.dicas_gerais) && roteiro.dicas_gerais.length) {
    linhas.push("## Dicas gerais", "", ...roteiro.dicas_gerais.map((d) => `- ${d}`), "");
  }
  return linhas.join("\n");
}

function nomeArquivo(destino) {
  const base = destino
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 40);
  return `roteiro-${base || "viagem"}.md`;
}

function baixarMarkdown() {
  if (!ultimoRoteiro) return;
  const blob = new Blob([gerarMarkdown(ultimoRoteiro)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = el("a", { attrs: { href: url, download: nomeArquivo(ultimoRoteiro.dados.roteiro.destino) } });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  mostrarToast("Download do roteiro iniciado");
}

/* ------------------------------------------------------------------ */
/* Scroll-Spy para destacar a seção visível na navegação               */
/* ------------------------------------------------------------------ */
function configurarScrollSpy() {
  if (typeof IntersectionObserver !== "function") return;
  const linksNav = Array.from(document.querySelectorAll(".nav-links a, .bottom-nav-item"));
  const secoesIds = ["como-funciona", "planejador", "destinos-populares", "resultado", "duvidas"];
  const secoes = secoesIds.map((id) => document.getElementById(id)).filter(Boolean);
  if (!secoes.length || !linksNav.length) return;

  const observador = new IntersectionObserver(
    (entradas) => {
      const visivel = entradas.find((e) => e.isIntersecting);
      if (!visivel || !visivel.target.id) return;
      const alvoHref = `#${visivel.target.id}`;
      for (const link of linksNav) {
        link.classList.toggle("nav-ativo", link.getAttribute("href") === alvoHref);
      }
    },
    { rootMargin: "-25% 0px -55% 0px", threshold: 0.05 }
  );

  for (const secao of secoes) observador.observe(secao);
}

sincronizarChipsAtivos();
configurarScrollSpy();
restaurarDoNavegador();

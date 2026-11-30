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
const botao = document.getElementById("botao-gerar");
const botaoExemplo = document.getElementById("botao-exemplo");
const botaoHeroDemo = document.getElementById("botao-hero-demo");
const cartoesDestino = Array.from(document.querySelectorAll(".card-destino"));
const toggleTema = document.getElementById("toggle-tema");
const textoBotao = botao.querySelector(".botao-texto");
const caixaErro = document.getElementById("erro");
const resultado = document.getElementById("resultado");
const observacoes = document.getElementById("observacoes");
const contadorObs = document.getElementById("contador-obs");
const resumoDiaria = document.getElementById("resumo-diaria");

let emAndamento = false;
let ultimoRoteiro = null;
let atividadesExcluidas = new Set();
let bagagemMarcada = new Set();
const cacheExemplos = new Map();

observacoes.addEventListener("input", () => {
  contadorObs.textContent = `${observacoes.value.length}/300`;
});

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
  if (input) input.addEventListener("input", atualizarChecksDosCampos);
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

  const escolhidos = new Set(pedido.interesses || []);
  for (const check of form.querySelectorAll('input[name="interesses"]')) {
    check.checked = escolhidos.has(check.value);
  }
  for (const radio of form.querySelectorAll('input[name="ritmo"]')) {
    radio.checked = radio.value === (pedido.ritmo || "moderado");
  }
  atualizarResumoDiaria();
  atualizarChecksDosCampos();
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
  };
}

function salvarNoNavegador() {
  if (!ultimoRoteiro) return;
  try {
    const registro = {
      versao: VERSAO_ESTADO,
      salvoEm: Date.now(),
      pedido: ultimoRoteiro.pedido,
      dados: ultimoRoteiro.dados,
      atividadesExcluidas: Array.from(atividadesExcluidas),
      bagagemMarcada: Array.from(bagagemMarcada),
    };
    localStorage.setItem(CHAVE_STORAGE, JSON.stringify(registro));
  } catch {
    /* modo privado ou cota esgotada */
  }
}

function limparDoNavegador() {
  ultimoRoteiro = null;
  atividadesExcluidas = new Set();
  bagagemMarcada = new Set();
  try {
    localStorage.removeItem(CHAVE_STORAGE);
    localStorage.removeItem(CHAVE_LEGADA_V1);
  } catch {
    /* ignora */
  }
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

    if (!migrado) return;
    ultimoRoteiro = { pedido: migrado.pedido, dados: migrado.dados };
    atividadesExcluidas = new Set(migrado.atividadesExcluidas);
    bagagemMarcada = new Set(migrado.bagagemMarcada);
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
  resultado.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Resultado do Roteiro", attrs: { id: "titulo-resultado" } }),
    el("div", { classe: "banner-chamada", attrs: { id: "vazio" } }, [
      el("div", { classe: "banner-chamada-texto" }, [
        el("span", { classe: "badge-tag badge-banner", texto: "Seu Roteiro Sob Medida" }),
        el("h3", { classe: "titulo-banner", texto: "Pronto para Decolar?" }),
        el("p", {
          texto: "Preencha os campos acima ou toque em “Carregar roteiro de exemplo” para ver a programação dia a dia, o gráfico de gastos por categoria e o checklist de bagagem.",
        }),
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
      "A geração por IA não está ativa neste ambiente agora. Toque em “Carregar roteiro de exemplo” no topo do formulário para testar um roteiro completo."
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
    ultimoRoteiro = { pedido, dados };
    salvarNoNavegador();
    renderizarResultado(pedido, dados);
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
  const tentativas = Number(dados.tentativas) || 1;
  if (tempo <= 0) return "Exemplo auditado pelo servidor";
  const textoTempo = `${tempo.toLocaleString("pt-BR")}s`;
  return dados.corrigido || tentativas > 1
    ? `Autocorrigido na ${tentativas}ª tentativa · ${textoTempo}`
    : `Auditado na 1ª tentativa · ${textoTempo}`;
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

  const botaoCopiar = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Copiar texto",
    attrs: { type: "button" },
  });
  botaoCopiar.addEventListener("click", async () => {
    if (!ultimoRoteiro || !navigator.clipboard || botaoCopiar.disabled) return;
    botaoCopiar.disabled = true;
    try {
      await navigator.clipboard.writeText(gerarMarkdown(ultimoRoteiro));
      botaoCopiar.textContent = "Copiado";
      setTimeout(() => {
        botaoCopiar.textContent = "Copiar texto";
        botaoCopiar.disabled = false;
      }, 1800);
    } catch {
      botaoCopiar.textContent = "Falha ao copiar";
      setTimeout(() => {
        botaoCopiar.textContent = "Copiar texto";
        botaoCopiar.disabled = false;
      }, 1800);
    }
  });

  const botaoImprimir = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Imprimir / PDF",
    attrs: { type: "button" },
  });
  botaoImprimir.addEventListener("click", () => window.print());

  const botaoLimpar = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Limpar",
    attrs: { type: "button" },
  });
  botaoLimpar.addEventListener("click", () => {
    limparDoNavegador();
    renderizarEstadoVazio();
  });

  const botaoBaixar = el("button", {
    classe: "btn btn-escuro btn-pequeno",
    texto: "Baixar Markdown",
    attrs: { type: "button" },
  });
  botaoBaixar.addEventListener("click", baixarMarkdown);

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
        el("div", { classe: "acoes-roteiro" }, [botaoCompartilhar, botaoCopiar, botaoImprimir, botaoLimpar, botaoBaixar]),
      ]),
      el("p", { texto: roteiro.resumo }),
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
    painelOrcamento(calcularOrcamentoAtivo(pedido, roteiro)),
  ]);
  blocos.push(containerOrcamento);

  if (roteiro.dias.length > 1) {
    blocos.push(criarFiltroDeDias(roteiro.dias));
  }

  roteiro.dias.forEach((dia) => {
    blocos.push(
      cartaoDia(dia, roteiro.destino, () => {
        salvarNoNavegador();
        containerOrcamento.replaceChildren(painelOrcamento(calcularOrcamentoAtivo(pedido, roteiro)));
      })
    );
  });

  if (bagagem.length) {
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

  return el("nav", { classe: "filtro-dias", attrs: { "aria-label": "Filtrar por dia do roteiro" } }, botoes);
}

function metrica(rotulo, valor, classeValor = "") {
  return el("div", { classe: "metrica" }, [
    el("span", { classe: "metrica-rotulo", texto: rotulo }),
    el("span", { classe: `metrica-valor ${classeValor}`.trim(), texto: valor }),
  ]);
}

function painelOrcamento(orc) {
  const sobrou = orc.diferenca_brl >= 0;
  const usado = Math.max(0, orc.percentual_usado);

  const preenchimento = el("div", { classe: `uso-preenchimento${orc.dentro_do_orcamento ? "" : " estourou"}` });
  preenchimento.style.width = `${Math.min(usado, 100)}%`;

  const maiorCategoria = Math.max(...Object.values(orc.por_categoria), 0);
  const barras = Object.entries(ROTULOS_CATEGORIA).map(([chave, rotulo]) => {
    const valor = orc.por_categoria[chave] || 0;
    const barra = el("div", { classe: `barra-preenchimento cat-${chave}` });
    barra.style.width = maiorCategoria > 0 ? `${(valor / maiorCategoria) * 100}%` : "0";
    const fatia = orc.total_brl > 0 ? Math.round((valor / orc.total_brl) * 100) : 0;
    return el("li", {}, [
      el("div", { classe: "barra-topo" }, [
        el("span", { texto: rotulo }),
        el("span", { texto: `${brl(valor)} (${fatia}%)` }),
      ]),
      el("div", { classe: "barra-trilho", attrs: { "aria-hidden": "true" } }, [barra]),
    ]);
  });

  const notaSimulador = atividadesExcluidas.size > 0
    ? `Simulação ativa: ${atividadesExcluidas.size} atividade(s) desmarcada(s) do cálculo.`
    : "Somas feitas pelo servidor. Dica: desmarque atividades nos dias abaixo para simular economia.";

  return el("article", { classe: "cartao", attrs: { "aria-labelledby": "titulo-orcamento" } }, [
    el("h3", { texto: "Painel de orçamento", attrs: { id: "titulo-orcamento" } }),
    el("p", { classe: "dica", texto: notaSimulador }),
    el("div", { classe: "metricas" }, [
      metrica("Total estimado", brl(orc.total_brl)),
      metrica("Seu orçamento", brl(orc.orcamento_brl)),
      metrica(sobrou ? "Sobra" : "Acima do orçamento", brl(Math.abs(orc.diferenca_brl)), sobrou ? "valor-ok" : "valor-alerta"),
      metrica("Por pessoa/dia", brl(orc.por_pessoa_dia_brl)),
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
    el("h4", { texto: "Gasto por categoria" }),
    el("ul", { classe: "barras" }, barras),
  ]);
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
        el("h4", { texto: ROTULOS_PERIODO[periodo] }),
        el("ul", { classe: "atividades" }, itens),
      ]);
    })
    .filter(Boolean);

  const conteudoPeriodos = periodos.length
    ? periodos
    : [el("p", { classe: "dica", texto: "Nenhuma atividade programada para este dia." })];

  return el("article", { classe: "cartao", attrs: { "data-cartao-dia": String(dia.numero) } }, [
    el("div", { classe: "dia-cabecalho" }, [
      el("div", {}, [
        el("span", { classe: "dia-numero", texto: `Dia ${dia.numero}` }),
        el("h3", { texto: dia.titulo }),
      ]),
      el("div", { classe: "dia-totais" }, [
        el("span", { classe: "dia-hospedagem", texto: `Hospedagem: ${brl(dia.hospedagem_brl)}` }),
        spanSubtotal,
      ]),
    ]),
    ...conteudoPeriodos,
    dia.dica_do_dia ? el("p", { classe: "dica-dia", texto: `Dica do dia: ${dia.dica_do_dia}` }) : null,
  ].filter(Boolean));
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

function cartaoBagagem(itens) {
  return el("article", { classe: "cartao" }, [
    el("h3", { texto: "Checklist de bagagem (gerado em Python)" }),
    el("p", { classe: "dica", texto: "Sugestões determinísticas baseadas nos seus interesses e época da viagem, sem gastar tokens da IA." }),
    el(
      "ul",
      { classe: "grid-bagagem" },
      itens.map((texto) => {
        const input = el("input", { attrs: { type: "checkbox" } });
        input.checked = bagagemMarcada.has(texto);
        input.addEventListener("change", () => {
          if (input.checked) bagagemMarcada.add(texto);
          else bagagemMarcada.delete(texto);
          salvarNoNavegador();
        });
        return el("li", {}, [
          el("label", { classe: "item-bagagem" }, [
            input,
            el("span", { texto }),
          ]),
        ]);
      })
    ),
  ]);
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
  if (bagagem.length) {
    linhas.push(
      "## Checklist de bagagem",
      "",
      ...bagagem.map((item) => `- [${bagagemMarcada.has(item) ? "x" : " "}] ${item}`),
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
}

restaurarDoNavegador();

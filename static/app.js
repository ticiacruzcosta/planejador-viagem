/* Planejador de Viagem com IA — frontend sem framework.
 *
 * Regra de segurança: textos que vêm da IA NUNCA são interpretados como HTML.
 * Todos os elementos são criados com document.createElement e preenchidos com
 * textContent, então um "<script>" vindo da IA aparece como texto inofensivo.
 */
"use strict";

const TEMPO_LIMITE_MS = 120_000;
const CHAVE_STORAGE = "voyage_ia_ultimo_roteiro_v1";
const CHAVE_TEMA = "voyage_ia_tema";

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

/* Atalho para criar elementos com texto puro (nunca HTML). */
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
/* Referências da página                                                */
/* ------------------------------------------------------------------ */
const form = document.getElementById("form-roteiro");
const botao = document.getElementById("botao-gerar");
const botaoExemplo = document.getElementById("botao-exemplo");
const toggleTema = document.getElementById("toggle-tema");
const textoBotao = botao.querySelector(".botao-texto");
const caixaErro = document.getElementById("erro");
const resultado = document.getElementById("resultado");
const observacoes = document.getElementById("observacoes");
const contadorObs = document.getElementById("contador-obs");
const resumoDiaria = document.getElementById("resumo-diaria");

let ultimoRoteiro = null; // guardado para download/cópia/localStorage
// Guarda chaves "dia-indice" das atividades desmarcadas pelo usuário no simulador
let atividadesExcluidas = new Set();

observacoes.addEventListener("input", () => {
  contadorObs.textContent = `${observacoes.value.length}/300`;
});

/* ------------------------------------------------------------------ */
/* Componente Toggle Switch ☀️ / 🌙 (do UI Kit)                         */
/* ------------------------------------------------------------------ */
function temaEscuroAtivo() {
  const salvo = document.documentElement.getAttribute("data-tema");
  if (salvo === "dark") return true;
  if (salvo === "light") return false;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function aplicarTema(tema) {
  if (tema === "dark" || tema === "light") {
    document.documentElement.setAttribute("data-tema", tema);
  }
  if (toggleTema) {
    toggleTema.setAttribute("aria-checked", String(temaEscuroAtivo()));
  }
}

(function iniciarTema() {
  try {
    const salvo = localStorage.getItem(CHAVE_TEMA);
    if (salvo === "dark" || salvo === "light") aplicarTema(salvo);
    else aplicarTema();
  } catch {
    aplicarTema();
  }
})();

if (toggleTema) {
  toggleTema.addEventListener("click", () => {
    const novoTema = temaEscuroAtivo() ? "light" : "dark";
    aplicarTema(novoTema);
    try {
      localStorage.setItem(CHAVE_TEMA, novoTema);
    } catch {
      /* ignora */
    }
  });
}

/* ------------------------------------------------------------------ */
/* Indicador de validação em tempo real (✓ verde do UI Kit)             */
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
    const grupo = input.closest(".campo-mindora, .campo-underline");
    const bolinha = grupo ? grupo.querySelector(".status-bolinha") : null;
    const valido = campoEstaValido(input);
    if (grupo) {
      if (valido) {
        input.removeAttribute("aria-invalid");
        grupo.setAttribute("data-valido", "true");
        if (bolinha) bolinha.textContent = "✓";
      } else {
        grupo.removeAttribute("data-valido");
      }
    }
  }
}

for (const id of ["destino", "dias", "viajantes", "orcamento_brl", "epoca"]) {
  const input = document.getElementById(id);
  if (input) input.addEventListener("input", atualizarChecksDosCampos);
}

/* ------------------------------------------------------------------ */
/* Componente Accordion (+ / ✕ do UI Kit)                               */
/* ------------------------------------------------------------------ */
for (const item of document.querySelectorAll(".acordeao-item")) {
  const gatilho = item.querySelector(".acordeao-gatilho");
  const corpo = item.querySelector(".acordeao-corpo");
  const icone = item.querySelector(".acordeao-icone");
  if (!gatilho || !corpo || !icone) continue;

  gatilho.addEventListener("click", () => {
    const aberto = item.getAttribute("data-aberto") === "true";
    const novoEstado = !aberto;
    item.setAttribute("data-aberto", String(novoEstado));
    gatilho.setAttribute("aria-expanded", String(novoEstado));
    corpo.hidden = !novoEstado;
    icone.textContent = novoEstado ? "✕" : "+";
  });
}

/* ------------------------------------------------------------------ */
/* Resumo em tempo real: quanto dá por pessoa/dia antes de enviar       */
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
/* Preencher o formulário a partir de um objeto de pedido               */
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
/* Carregar roteiro de exemplo (funciona para Lisboa, Chapada e Gramado)*/
/* ------------------------------------------------------------------ */
async function carregarRoteiroDeExemplo(destinoPreferido = "") {
  esconderErro();
  limparMarcacoesDeErro();
  if (botaoExemplo) botaoExemplo.disabled = true;
  try {
    const consulta = destinoPreferido || document.getElementById("destino").value || "lisboa";
    const resposta = await fetch(`/api/exemplo?destino=${encodeURIComponent(consulta)}`);
    if (!resposta.ok) {
      mostrarErro("Não foi possível carregar o roteiro de exemplo.");
      return;
    }
    const pacote = await resposta.json();
    atividadesExcluidas = new Set();
    ultimoRoteiro = pacote;
    preencherFormulario(pacote.pedido);
    salvarNoNavegador(pacote);
    renderizarResultado(pacote.pedido, pacote.dados);
  } catch {
    mostrarErro("Falha de conexão ao carregar o exemplo.");
  } finally {
    if (botaoExemplo) botaoExemplo.disabled = false;
  }
}

if (botaoExemplo) {
  botaoExemplo.addEventListener("click", () => carregarRoteiroDeExemplo());
}
const botaoHeroDemo = document.getElementById("botao-hero-demo");
if (botaoHeroDemo) {
  botaoHeroDemo.addEventListener("click", () => carregarRoteiroDeExemplo("lisboa"));
}

/* ------------------------------------------------------------------ */
/* Preenchimento rápido ao clicar em "Destinos Populares"               */
/* ------------------------------------------------------------------ */
for (const card of document.querySelectorAll(".card-destino")) {
  card.addEventListener("click", () => {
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

    esconderErro();
    limparMarcacoesDeErro();
    atualizarChecksDosCampos();
    document.getElementById("planejador").scrollIntoView({ behavior: "smooth", block: "center" });
    botao.focus();
  });
}

/* ------------------------------------------------------------------ */
/* Persistência no navegador (localStorage)                             */
/* ------------------------------------------------------------------ */
function salvarNoNavegador(pacote) {
  try {
    localStorage.setItem(CHAVE_STORAGE, JSON.stringify(pacote));
  } catch {
    /* modo privado ou quota cheia: ignora silenciosamente */
  }
}

function restaurarDoNavegador() {
  try {
    const bruto = localStorage.getItem(CHAVE_STORAGE);
    if (!bruto) return;
    const pacote = JSON.parse(bruto);
    if (pacote && pacote.pedido && pacote.dados && pacote.dados.roteiro) {
      ultimoRoteiro = pacote;
      preencherFormulario(pacote.pedido);
      renderizarResultado(pacote.pedido, pacote.dados, { rolar: false });
    }
  } catch {
    /* JSON antigo ou inválido: ignora */
  }
}

/* ------------------------------------------------------------------ */
/* Leitura e validação do formulário (o servidor valida de novo!)       */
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

function limparMarcacoesDeErro() {
  for (const item of form.querySelectorAll("[aria-invalid]")) item.removeAttribute("aria-invalid");
}

function marcarCampo(nome) {
  const alvo = document.getElementById(nome);
  if (alvo) {
    alvo.setAttribute("aria-invalid", "true");
    const grupo = alvo.closest(".campo-mindora, .campo-underline");
    if (grupo) {
      grupo.removeAttribute("data-valido");
      const bolinha = grupo.querySelector(".status-bolinha");
      if (bolinha) bolinha.textContent = "✕";
    }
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
/* Mensagens de erro                                                    */
/* ------------------------------------------------------------------ */
const NOMES_CAMPOS = {
  destino: "Destino", dias: "Dias", viajantes: "Viajantes", orcamento_brl: "Orçamento",
  epoca: "Época", interesses: "Interesses", ritmo: "Ritmo", observacoes: "Observações",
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
    marcarCampo(campo);
    return `${NOMES_CAMPOS[campo] || campo}: ${mensagem}`;
  });
}

async function tratarRespostaDeErro(resposta) {
  let corpo = {};
  try {
    corpo = await resposta.json();
  } catch {
    /* corpo não era JSON: usa as mensagens padrão abaixo */
  }
  const detalhe = typeof corpo.detail === "string" ? corpo.detail : "";

  if (resposta.status === 422) {
    const erros = Array.isArray(corpo.erros) ? corpo.erros : [];
    mostrarErro("Alguns campos estão inválidos:", errosDeCampo(erros));
  } else if (resposta.status === 429) {
    const segundos = Number(resposta.headers.get("Retry-After"));
    const espera = Number.isFinite(segundos) && segundos > 0
      ? ` Tente de novo em cerca de ${Math.ceil(segundos / 60)} minuto(s).`
      : "";
    mostrarErro((detalhe || "Muitos pedidos.") + espera);
  } else if (resposta.status === 503) {
    mostrarErro(
      (detalhe || "Serviço indisponível no momento.") +
      " Dica: clique em 'VER ROTEIRO DE EXEMPLO' acima para testar o roteiro desse destino sem chave de API."
    );
  } else if (resposta.status === 413) {
    mostrarErro("Os dados enviados são grandes demais. Encurte as observações.");
  } else {
    mostrarErro(detalhe || "Não foi possível gerar o roteiro agora. Tente novamente em instantes.");
  }
}

/* ------------------------------------------------------------------ */
/* Estado de carregamento                                               */
/* ------------------------------------------------------------------ */
function definirCarregando(carregando) {
  botao.disabled = carregando;
  botao.setAttribute("aria-busy", String(carregando));
  resultado.setAttribute("aria-busy", String(carregando));
  textoBotao.textContent = carregando ? "GERANDO…" : "GERAR ROTEIRO";
}

/* ------------------------------------------------------------------ */
/* Envio                                                                */
/* ------------------------------------------------------------------ */
form.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  esconderErro();
  limparMarcacoesDeErro();

  const pedido = lerFormulario();
  const errosLocais = validarNoNavegador(pedido);
  if (errosLocais.length) {
    const textos = errosLocais.map(({ campo, mensagem }) => {
      marcarCampo(campo);
      return mensagem;
    });
    mostrarErro("Revise os campos:", textos);
    return;
  }

  definirCarregando(true);
  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  try {
    const resposta = await fetch("/api/roteiro", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pedido),
      signal: controle.signal,
    });
    if (!resposta.ok) {
      await tratarRespostaDeErro(resposta);
      return;
    }
    const dados = await resposta.json();
    atividadesExcluidas = new Set();
    ultimoRoteiro = { pedido, dados };
    salvarNoNavegador(ultimoRoteiro);
    renderizarResultado(pedido, dados);
  } catch (erro) {
    if (erro.name === "AbortError") {
      mostrarErro("A geração demorou demais. Tente novamente, talvez com menos dias.");
    } else {
      mostrarErro("Falha de conexão com o servidor. Verifique sua internet e tente de novo.");
    }
  } finally {
    clearTimeout(temporizador);
    definirCarregando(false);
  }
});

/* ------------------------------------------------------------------ */
/* Simulador de orçamento no navegador (ao marcar/desmarcar atividade)  */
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
/* Renderização (só textContent)                                        */
/* ------------------------------------------------------------------ */
function renderizarResultado(pedido, dados, opcoes = { rolar: true }) {
  const { roteiro, avisos, checklist_bagagem: bagagem = [] } = dados;
  const blocos = [];

  // Botões de ação no padrão do UI Kit: Contornados (LOG IN) e Sólido (CREATE)
  const botaoCopiar = el("button", { classe: "btn btn-contorno btn-pequeno", texto: "COPIAR TEXTO", attrs: { type: "button" } });
  botaoCopiar.addEventListener("click", async () => {
    if (!ultimoRoteiro || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(gerarMarkdown(ultimoRoteiro));
      botaoCopiar.textContent = "COPIADO! ✓";
      setTimeout(() => { botaoCopiar.textContent = "COPIAR TEXTO"; }, 2000);
    } catch {
      botaoCopiar.textContent = "ERRO AO COPIAR";
    }
  });

  const botaoImprimir = el("button", { classe: "btn btn-contorno btn-pequeno", texto: "IMPRIMIR / PDF", attrs: { type: "button" } });
  botaoImprimir.addEventListener("click", () => window.print());

  const botaoBaixar = el("button", { classe: "btn btn-escuro btn-pequeno", texto: "BAIXAR MARKDOWN →", attrs: { type: "button" } });
  botaoBaixar.addEventListener("click", baixarMarkdown);

  blocos.push(
    el("article", { classe: "cartao" }, [
      el("div", { classe: "cabecalho-roteiro" }, [
        el("div", {}, [
          el("h2", { texto: `Roteiro: ${roteiro.destino}` }),
          el("p", { texto: `${pedido.dias} dia(s) · ${pedido.viajantes} viajante(s) · ritmo ${pedido.ritmo} · ${pedido.epoca}` }),
        ]),
        el("div", { classe: "acoes-roteiro" }, [botaoCopiar, botaoImprimir, botaoBaixar]),
      ]),
      el("p", { texto: roteiro.resumo }),
    ])
  );

  // Avisos da verificação do servidor
  if (avisos.length) {
    blocos.push(
      el("div", { classe: "alerta alerta-aviso", attrs: { role: "status" } }, [
        el("p", { texto: "Atenção: o roteiro não passou em todas as verificações automáticas." }),
        el("ul", {}, avisos.map((a) => el("li", { texto: a }))),
      ])
    );
  }

  // Container do painel de orçamento (para re-renderizar rápido quando o usuário desmarcar atividades)
  const containerOrcamento = el("div", { attrs: { id: "container-orcamento" } }, [
    painelOrcamento(calcularOrcamentoAtivo(pedido, roteiro)),
  ]);
  blocos.push(containerOrcamento);

  // Barra de filtro rápido de dias ("Todos os dias" | "Dia 1" | "Dia 2"...)
  if (roteiro.dias.length > 1) {
    blocos.push(criarFiltroDeDias(roteiro.dias));
  }

  // Cartões de cada dia
  roteiro.dias.forEach((dia) => {
    blocos.push(cartaoDia(dia, () => {
      containerOrcamento.replaceChildren(painelOrcamento(calcularOrcamentoAtivo(pedido, roteiro)));
    }));
  });

  // Checklist determinístico de bagagem gerado em Python
  if (bagagem.length) {
    blocos.push(cartaoBagagem(bagagem));
  }

  if (roteiro.dicas_gerais.length) {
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
  preenchimento.style.width = `${Math.min(usado, 100)}%`; // CSSOM: permitido pela CSP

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

function cartaoDia(dia, aoAlterarSimulacao) {
  const spanSubtotal = el("span", { classe: "dia-subtotal", texto: `Total do dia: ${brl(subtotalDoDia(dia))}` });

  const periodos = ["manha", "tarde", "noite"].map((periodo) => {
    const itens = [];
    dia.atividades.forEach((atividade, idx) => {
      if (atividade.periodo !== periodo) return;
      const chave = `${dia.numero}-${idx}`;
      itens.push(
        itemAtividade(atividade, chave, () => {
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
  });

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
    ...periodos,
    dia.dica_do_dia ? el("p", { classe: "dica-dia", texto: `Dica do dia: ${dia.dica_do_dia}` }) : null,
  ].filter(Boolean));
}

function itemAtividade(atividade, chave, aoMudar) {
  const ativa = !atividadesExcluidas.has(chave);
  const check = el("input", {
    classe: "atividade-check",
    attrs: { type: "checkbox", "aria-label": `Incluir ${atividade.nome} no orçamento` },
  });
  check.checked = ativa;

  const li = el("li", { classe: `atividade${ativa ? "" : " desativada"}` }, [
    el("label", { classe: "atividade-check-label" }, [
      check,
      el("span", { classe: "atividade-nome", texto: atividade.nome }),
      el("span", { classe: `selo cat-${atividade.categoria}`, texto: ROTULO_SELO[atividade.categoria] || atividade.categoria }),
    ]),
    el("span", { classe: "atividade-custo", texto: atividade.custo_brl > 0 ? brl(atividade.custo_brl) : "Grátis" }),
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
      itens.map((texto) =>
        el("li", {}, [
          el("label", { classe: "item-bagagem" }, [
            el("input", { attrs: { type: "checkbox" } }),
            el("span", { texto }),
          ]),
        ])
      )
    ),
  ]);
}

/* ------------------------------------------------------------------ */
/* Download em Markdown (texto puro, gerado no navegador)              */
/* ------------------------------------------------------------------ */
function gerarMarkdown({ pedido, dados }) {
  const { roteiro, orcamento: orc, avisos, checklist_bagagem: bagagem = [] } = dados;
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
    if (dia.dica_do_dia) linhas.push(`> 💡 ${dia.dica_do_dia}`, "");
  }
  if (bagagem.length) {
    linhas.push("## Checklist de bagagem", "", ...bagagem.map((item) => `- [ ] ${item}`), "");
  }
  if (roteiro.dicas_gerais.length) {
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

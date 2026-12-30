/* Renderização do roteiro, orçamento, filtro de dias, atividades e checklist de bagagem.
 * 100% seguro contra XSS (apenas createElement + textContent).
 */

import { brl, el, mostrarToast, ROTULO_SELO, ROTULOS_CATEGORIA, ROTULOS_PERIODO } from "./dom.js";
import { baixarMarkdown, compartilharViaWhatsApp, copiarRoteiroComoTexto } from "./export.js";
import {
  calcularOrcamentoAtivo,
  calcularOrcamentoTotalSemExclusoes,
  estado,
  obterListaCompletaBagagem,
  subtotalDoDia,
} from "./state.js";

function rotuloTelemetria(dados) {
  const tempo = Number(dados.tempo_s) || 0;
  if (tempo <= 0) return "Roteiro de inspiração";
  return `Pronto em ${tempo.toLocaleString("pt-BR")}s`;
}

function urlGoogleMaps(nomeAtividade, destino) {
  const busca = `${nomeAtividade} ${destino || ""}`.trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(busca)}`;
}

export function renderizarEsqueleto(
  resultadoEl,
  diasPedidos = 3,
  opcoes = {}
) {
  const mensagemInicial =
    typeof opcoes === "string"
      ? opcoes
      : opcoes.mensagem || "Gerando seu roteiro…";
  const detalheInicial =
    typeof opcoes === "object" && opcoes.detalhe
      ? opcoes.detalhe
      : "Estamos preparando a programação e conferindo os valores no servidor.";
  const modoInicial = typeof opcoes === "object" && opcoes.modo ? opcoes.modo : "normal";
  const progressoInicial =
    typeof opcoes === "object" && Number.isFinite(opcoes.progresso) ? opcoes.progresso : null;
  const etapasIniciais =
    typeof opcoes === "object" && Array.isArray(opcoes.etapas) ? opcoes.etapas : [];
  const etapaAtivaInicial =
    typeof opcoes === "object" && Number.isInteger(opcoes.etapaAtiva) ? opcoes.etapaAtiva : 0;

  const tituloStatus = el("p", { classe: "esqueleto-status", texto: mensagemInicial });
  const textoDetalhe = el("p", { classe: "progresso-detalhe", texto: detalheInicial });
  const rotuloProgresso = el("span", {
    classe: "progresso-rotulo",
    texto: typeof opcoes === "object" && opcoes.textoProgresso ? opcoes.textoProgresso : "",
    attrs: { "aria-hidden": "true" },
  });
  const regiaoAnuncio = el("div", {
    classe: "visualmente-oculto",
    texto: typeof opcoes === "object" && opcoes.anuncio ? opcoes.anuncio : mensagemInicial,
    attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true" },
  });
  const barraPreenchimento = el("div", {
    classe: `progresso-barra${progressoInicial === null ? " indeterminada" : ""}`,
  });
  if (progressoInicial !== null) {
    barraPreenchimento.style.width = `${Math.min(100, Math.max(0, progressoInicial))}%`;
  }

  const trilhoProgresso = el(
    "div",
    {
      classe: "progresso-trilho",
      attrs: {
        role: "progressbar",
        "aria-label": "Progresso da geração do roteiro",
        "aria-valuemin": "0",
        "aria-valuemax": "100",
      },
    },
    [barraPreenchimento]
  );
  if (progressoInicial !== null) {
    trilhoProgresso.setAttribute("aria-valuenow", String(Math.round(progressoInicial)));
  }

  const listaEtapasEl = etapasIniciais.length
    ? el("ol", { classe: "progresso-etapas", attrs: { "aria-label": "Etapas de geração" } })
    : null;
  const itensEtapa = [];

  const renderizarEtapas = (indiceAtivo) => {
    if (!listaEtapasEl) return;
    for (let idx = 0; idx < itensEtapa.length; idx += 1) {
      const { li, icone } = itensEtapa[idx];
      const concluida = idx < indiceAtivo;
      const ativa = idx === indiceAtivo;
      li.classList.toggle("etapa-concluida", concluida);
      li.classList.toggle("etapa-ativa", ativa);
      li.classList.toggle("etapa-pendente", !concluida && !ativa);
      if (ativa) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
      icone.textContent = concluida ? "✓" : ativa ? "●" : String(idx + 1);
    }
  };

  if (listaEtapasEl) {
    for (let idx = 0; idx < etapasIniciais.length; idx += 1) {
      const icone = el("span", { classe: "progresso-etapa-icone", attrs: { "aria-hidden": "true" } });
      const texto = el("span", { classe: "progresso-etapa-texto", texto: etapasIniciais[idx] });
      const li = el("li", { classe: "progresso-etapa" }, [icone, texto]);
      itensEtapa.push({ li, icone });
      listaEtapasEl.append(li);
    }
    renderizarEtapas(etapaAtivaInicial);
  }

  let rodapeAcoes = null;
  if (typeof opcoes === "object" && typeof opcoes.aoCancelar === "function") {
    const btnCancelar = el("button", {
      classe: "btn btn-contorno btn-pequeno",
      texto: opcoes.rotuloCancelar || "Cancelar",
      attrs: { type: "button" },
    });
    btnCancelar.addEventListener("click", () => {
      btnCancelar.disabled = true;
      btnCancelar.textContent = "Cancelando…";
      regiaoAnuncio.textContent = "Cancelando a geração do roteiro.";
      opcoes.aoCancelar();
    });
    rodapeAcoes = el("div", { classe: "progresso-acoes" }, [
      el("p", {
        classe: "progresso-dica",
        texto: "Você pode continuar navegando pela página enquanto isso ou cancelar para ajustar os dados.",
      }),
      btnCancelar,
    ]);
  }

  const painelProgresso = el(
    "div",
    {
      classe: `progresso-carregamento modo-${modoInicial}`,
    },
    [
      regiaoAnuncio,
      el("div", { classe: "progresso-cabecalho" }, [tituloStatus, rotuloProgresso]),
      trilhoProgresso,
      listaEtapasEl,
      textoDetalhe,
      rodapeAcoes,
    ]
  );

  const qtdDias = Math.min(Math.max(Number(diasPedidos) || 3, 1), 3);
  const blocos = [
    el("article", { classe: "cartao" }, [
      painelProgresso,
      el("div", { attrs: { "aria-hidden": "true" } }, [
        el("div", { classe: "esqueleto-linha esqueleto-titulo" }),
        el("div", { classe: "esqueleto-linha esqueleto-subtitulo" }),
        el("div", { classe: "esqueleto-linha esqueleto-curta" }),
      ]),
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

  resultadoEl.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Carregando roteiro", attrs: { id: "titulo-resultado" } }),
    ...blocos
  );
  const prefereMovimentoReduzido =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  resultadoEl.scrollIntoView({ behavior: prefereMovimentoReduzido ? "auto" : "smooth", block: "start" });

  let ultimoAnuncio = regiaoAnuncio.textContent;

  return {
    atualizar({ mensagem, detalhe, progresso, modo, textoProgresso, etapaAtiva, anuncio } = {}) {
      if (mensagem !== undefined) tituloStatus.textContent = mensagem;
      if (detalhe !== undefined) textoDetalhe.textContent = detalhe;
      if (textoProgresso !== undefined) rotuloProgresso.textContent = textoProgresso;
      if (modo) {
        painelProgresso.className = `progresso-carregamento modo-${modo}`;
      }
      if (Number.isInteger(etapaAtiva)) {
        renderizarEtapas(etapaAtiva);
      }
      if (anuncio && anuncio !== ultimoAnuncio) {
        ultimoAnuncio = anuncio;
        regiaoAnuncio.textContent = anuncio;
      }
      if (progresso === null) {
        barraPreenchimento.classList.add("indeterminada");
        barraPreenchimento.style.width = "";
        trilhoProgresso.removeAttribute("aria-valuenow");
      } else if (Number.isFinite(progresso)) {
        const clamped = Math.min(100, Math.max(0, progresso));
        barraPreenchimento.classList.remove("indeterminada");
        barraPreenchimento.style.width = `${clamped}%`;
        trilhoProgresso.setAttribute("aria-valuenow", String(Math.round(clamped)));
      }
    },
  };
}

export function renderizarEstadoVazio(resultadoEl, aoCarregarExemplo) {
  const btnExemploVazio = el("button", {
    classe: "btn btn-banner-claro",
    texto: "Ver exemplo de Lisboa agora →",
    attrs: { type: "button", id: "botao-vazio-exemplo" },
  });
  btnExemploVazio.addEventListener("click", () => aoCarregarExemplo("lisboa"));

  const btnMontar = el("button", {
    classe: "btn btn-cta-contorno",
    texto: "Montar meu roteiro",
    attrs: { type: "button" },
  });
  btnMontar.addEventListener("click", irParaFormulario);

  resultadoEl.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Resultado do Roteiro", attrs: { id: "titulo-resultado" } }),
    el("div", { classe: "banner-chamada banner-chamada-compacto", attrs: { id: "vazio" } }, [
      el("div", { classe: "banner-chamada-texto" }, [
        el("h3", { classe: "titulo-banner", texto: "Prefere testar antes de preencher?" }),
        el("p", {
          texto: "Carregue um roteiro completo de Lisboa para explorar os dias, o painel de orçamento e a lista de bagagem.",
        }),
        el("div", { classe: "banner-chamada-acoes" }, [btnExemploVazio, btnMontar]),
      ]),
    ])
  );
}

/**
 * Estado genérico de "sem dados": explica o que aconteceu e oferece ações.
 * @param {HTMLElement} resultadoEl
 * @param {{ titulo: string, mensagem: string, dica?: string,
 *           acoes?: Array<{ rotulo: string, aoClicar: () => void, principal?: boolean }> }} opcoes
 */
export function renderizarEstadoSemDados(resultadoEl, { titulo, mensagem, dica, acoes = [] }) {
  const botoes = acoes.filter(Boolean).map(({ rotulo, aoClicar, principal }) => {
    const btn = el("button", {
      classe: `btn btn-pequeno ${principal ? "btn-escuro" : "btn-contorno"}`,
      texto: rotulo,
      attrs: { type: "button" },
    });
    btn.addEventListener("click", aoClicar);
    return btn;
  });

  resultadoEl.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Resultado do Roteiro", attrs: { id: "titulo-resultado" } }),
    el("article", { classe: "cartao estado-sem-dados", attrs: { role: "status" } }, [
      el("span", { classe: "estado-sem-dados-icone", attrs: { "aria-hidden": "true" } }),
      el("h3", { classe: "estado-sem-dados-titulo", texto: titulo }),
      el("p", { classe: "estado-sem-dados-texto", texto: mensagem }),
      dica ? el("p", { classe: "dica", texto: dica }) : null,
      botoes.length ? el("div", { classe: "estado-sem-dados-acoes" }, botoes) : null,
    ])
  );
}

export function irParaFormulario() {
  const linkPlanejador = document.querySelector('.nav-links a[data-aba-alvo="planejador"]');
  const secaoForm = document.getElementById("planejador");
  if (secaoForm && secaoForm.hidden && linkPlanejador) {
    linkPlanejador.click();
  }
  const formEl = document.getElementById("form-roteiro");
  const toggleBtn = document.getElementById("toggle-formulario");
  if (formEl && formEl.hidden) {
    formEl.hidden = false;
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", "true");
      toggleBtn.textContent = "Recolher formulário";
    }
  }
  const destinoInput = document.getElementById("destino");
  const prefereMovimentoReduzido =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (secaoForm) secaoForm.scrollIntoView({ behavior: prefereMovimentoReduzido ? "auto" : "smooth", block: "start" });
  if (destinoInput) setTimeout(() => destinoInput.focus(), 250);
}

function criarFiltroDeDias(resultadoEl, dias, diaInicial = "1", aoMudarDia = null) {
  const botoes = [];
  const prefereMovimentoReduzido =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const lista = el("div", { classe: "filtro-dias-lista", attrs: { role: "tablist", "aria-label": "Dias do roteiro" } });

  const atualizarOverflow = () => {
    const maxScroll = lista.scrollWidth - lista.clientWidth;
    lista.classList.toggle("tem-overflow-esq", lista.scrollLeft > 4);
    lista.classList.toggle("tem-overflow-dir", maxScroll - lista.scrollLeft > 4);
  };

  const selecionar = (alvoNumero, { focar = false, rolarSecao = true } = {}) => {
    const alvoStr = String(alvoNumero);
    if (typeof aoMudarDia === "function") aoMudarDia(alvoStr);

    for (const b of botoes) {
      const ativo = b.dataset.dia === alvoStr;
      b.setAttribute("aria-selected", String(ativo));
      b.setAttribute("tabindex", ativo ? "0" : "-1");
      if (ativo) {
        b.scrollIntoView({
          behavior: prefereMovimentoReduzido ? "auto" : "smooth",
          inline: "center",
          block: "nearest",
        });
        if (focar) b.focus({ preventScroll: true });
      }
    }

    for (const cartao of resultadoEl.querySelectorAll("[data-cartao-dia]")) {
      const mostrar = alvoStr === "todos" || cartao.getAttribute("data-cartao-dia") === alvoStr;
      cartao.hidden = !mostrar;
    }

    if (rolarSecao) {
      const secaoDias = resultadoEl.querySelector(".cartao-dias");
      if (secaoDias && secaoDias.getBoundingClientRect().top < 72) {
        secaoDias.scrollIntoView({
          behavior: prefereMovimentoReduzido ? "auto" : "smooth",
          block: "start",
        });
      }
    }
    requestAnimationFrame(atualizarOverflow);
  };

  for (const dia of dias) {
    const ativoInicial = String(dia.numero) === String(diaInicial);
    const btn = el("button", {
      classe: "pilula-dia",
      texto: `Dia ${dia.numero}`,
      attrs: {
        type: "button",
        id: `aba-dia-${dia.numero}`,
        role: "tab",
        "aria-selected": String(ativoInicial),
        "aria-controls": `painel-dia-${dia.numero}`,
        tabindex: ativoInicial ? "0" : "-1",
        "data-dia": String(dia.numero),
        title: dia.titulo || `Dia ${dia.numero}`,
      },
    });
    btn.addEventListener("click", () => selecionar(dia.numero));
    botoes.push(btn);
  }

  const todosAtivoInicial = String(diaInicial) === "todos";
  const btnTodos = el("button", {
    classe: "pilula-dia",
    texto: `Todos (${dias.length})`,
    attrs: {
      type: "button",
      id: "aba-dia-todos",
      role: "tab",
      "aria-selected": String(todosAtivoInicial),
      tabindex: todosAtivoInicial ? "0" : "-1",
      "data-dia": "todos",
    },
  });
  btnTodos.addEventListener("click", () => selecionar("todos"));
  botoes.push(btnTodos);

  lista.append(...botoes);
  lista.addEventListener("scroll", atualizarOverflow, { passive: true });
  lista.addEventListener("keydown", (ev) => {
    const atual = botoes.indexOf(document.activeElement);
    if (atual === -1) return;
    let proximoIdx = -1;
    if (ev.key === "ArrowRight") proximoIdx = (atual + 1) % botoes.length;
    else if (ev.key === "ArrowLeft") proximoIdx = (atual - 1 + botoes.length) % botoes.length;
    else if (ev.key === "Home") proximoIdx = 0;
    else if (ev.key === "End") proximoIdx = botoes.length - 1;
    if (proximoIdx !== -1) {
      ev.preventDefault();
      selecionar(botoes[proximoIdx].dataset.dia, { focar: true, rolarSecao: false });
    }
  });

  if (typeof window !== "undefined") {
    requestAnimationFrame(atualizarOverflow);
    window.addEventListener("resize", atualizarOverflow, { passive: true });
  }

  return el("nav", { classe: "filtro-dias", attrs: { "aria-label": "Navegação por dia do roteiro" } }, [lista]);
}

function painelOrcamento(orc, totalOriginal, aoRestaurar, totalAtividades = 0) {
  const sobrou = orc.diferenca_brl >= 0;
  const usado = Math.max(0, orc.percentual_usado);
  const economia = Math.max(0, totalOriginal - orc.total_brl);

  const preenchimento = el("div", { classe: `uso-preenchimento${orc.dentro_do_orcamento ? "" : " estourou"}` });
  preenchimento.style.width = `${Math.min(usado, 100)}%`;

  const fatias = [];
  const partesGrafico = [];
  const legendaItens = Object.entries(ROTULOS_CATEGORIA).map(([chave, rotulo]) => {
    const valor = orc.por_categoria[chave] || 0;
    const fatia = orc.total_brl > 0 ? Math.round((valor / orc.total_brl) * 100) : 0;
    partesGrafico.push(`${rotulo}: ${brl(valor)} (${fatia}%)`);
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
  const descricaoGrafico = `Distribuição do orçamento por categoria: ${partesGrafico.join(", ")}.`;

  const todasDesmarcadas = totalAtividades > 0 && estado.atividadesExcluidas.size >= totalAtividades;
  const notaSimulador = todasDesmarcadas
    ? "Todas as atividades estão desmarcadas: o total abaixo considera só a hospedagem. Marque de novo as atividades que quiser ou toque em “Restaurar todas as atividades”."
    : estado.atividadesExcluidas.size > 0
      ? `Simulação ativa: ${estado.atividadesExcluidas.size} atividade(s) desmarcada(s) do cálculo.`
      : "Dica: desmarque atividades nos dias abaixo para simular quanto você economiza no orçamento.";

  let seloEconomia = null;
  if (estado.atividadesExcluidas.size > 0 && economia > 0) {
    seloEconomia = el("p", {
      classe: "selo-economia",
      texto: `✓ Você economizou ${brl(economia)} nesta simulação`,
    });
  }

  let botaoRestaurar = null;
  if (estado.atividadesExcluidas.size > 0) {
    botaoRestaurar = el("button", {
      classe: "btn-restaurar-atividades",
      texto: "Restaurar todas as atividades",
      attrs: { type: "button" },
    });
    botaoRestaurar.addEventListener("click", aoRestaurar);
  }

  return el("article", { classe: "cartao", attrs: { "aria-labelledby": "titulo-orcamento" } }, [
    el("div", { classe: "orcamento-topo" }, [
      el("h3", { texto: "Painel de orçamento", attrs: { id: "titulo-orcamento" } }),
      botaoRestaurar,
    ]),
    el("p", { classe: "dica", texto: notaSimulador }),
    seloEconomia,
    el("div", { classe: "orcamento-destaque" }, [
      el("div", { classe: "orcamento-kpi" }, [
        el("span", { classe: "orcamento-kpi-rotulo", texto: "Total estimado" }),
        el("strong", { classe: "orcamento-total-valor", texto: brl(orc.total_brl) }),
        el("span", { classe: "orcamento-teto-texto", texto: `de ${brl(orc.orcamento_brl)}` }),
      ]),
      el("div", { classe: "orcamento-kpi" }, [
        el("span", { classe: "orcamento-kpi-rotulo", texto: sobrou ? "Restante" : "Acima do teto" }),
        el("strong", {
          classe: `orcamento-kpi-valor ${sobrou ? "valor-ok" : "valor-alerta"}`,
          texto: brl(Math.abs(orc.diferenca_brl)),
        }),
        el("span", { classe: "orcamento-teto-texto", texto: `${brl(orc.por_pessoa_dia_brl)} /pessoa·dia` }),
      ]),
    ]),
    el("div", { classe: "uso" }, [
      el("div", { classe: "barra-topo" }, [
        el("span", { texto: orc.dentro_do_orcamento ? "Uso do orçamento" : "Acima do planejado" }),
        el("span", { texto: `${orc.percentual_usado.toLocaleString("pt-BR")}%` }),
      ]),
      el("div", {
        classe: "uso-trilho",
        attrs: {
          role: "progressbar",
          "aria-label": "Uso do orçamento",
          "aria-valuemin": "0",
          "aria-valuemax": "100",
          "aria-valuenow": String(Math.min(Math.round(usado), 100)),
          "aria-valuetext": `${orc.percentual_usado.toLocaleString("pt-BR")}% usado, ${orc.dentro_do_orcamento ? "dentro do planejado" : "acima do orçamento"}`,
        },
      }, [preenchimento]),
    ]),
    el("h4", { texto: "Por categoria" }),
    el("div", {
      classe: "barra-segmentada",
      attrs: { role: "img", "aria-label": descricaoGrafico },
    }, fatias),
    el("ul", { classe: "legenda-categorias" }, legendaItens),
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

function itemAtividade(atividade, destino, chave, aoMudar) {
  const ativa = !estado.atividadesExcluidas.has(chave);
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
      estado.atividadesExcluidas.delete(chave);
      li.classList.remove("desativada");
    } else {
      estado.atividadesExcluidas.add(chave);
      li.classList.add("desativada");
    }
    if (aoMudar) aoMudar();
  });

  return li;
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
      return el("section", { classe: `periodo periodo-${periodo}` }, [
        el("div", { classe: "periodo-cabecalho" }, [
          criarIconePeriodo(periodo),
          el("h4", { texto: ROTULOS_PERIODO[periodo] }),
          el("span", { classe: "periodo-contagem", texto: `${itens.length} ${itens.length === 1 ? "item" : "itens"}` }),
        ]),
        el("ul", { classe: "atividades" }, itens),
      ]);
    })
    .filter(Boolean);

  const conteudoPeriodos = periodos.length
    ? [el("div", { classe: "dia-timeline" }, periodos)]
    : [
        el("p", {
          classe: "estado-vazio-mini",
          texto:
            "Nenhuma atividade programada para este dia. Aproveite para descansar ou explorar por conta própria — se preferir um dia mais cheio, gere o roteiro de novo com ritmo “intenso”.",
        }),
      ];

  const corpoDia = el("div", { classe: "dia-corpo" }, [
    ...conteudoPeriodos,
    dia.dica_do_dia ? el("p", { classe: "dica-dia", texto: `Dica do dia: ${dia.dica_do_dia}` }) : null,
  ].filter(Boolean));

  return el(
    "article",
    {
      classe: "dia-bloco",
      attrs: {
        id: `painel-dia-${dia.numero}`,
        role: "tabpanel",
        "aria-labelledby": `aba-dia-${dia.numero}`,
        "data-cartao-dia": String(dia.numero),
      },
    },
    [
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
    corpoDia,
  ]);
}

function cartaoBagagem(itensBase, aoSalvar) {
  const compactoNoCelular =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 760px)").matches;
  const detalhes = el("details", { classe: "cartao bagagem-recolhivel" });
  if (!compactoNoCelular) detalhes.open = true;

  const renderizarConteudoBagagem = () => {
    const abertoAtual = detalhes.open;
    const todos = obterListaCompletaBagagem(itensBase);
    const total = todos.length;
    const prontos = todos.filter((i) => estado.bagagemMarcada.has(i.texto)).length;
    const pct = total > 0 ? Math.round((prontos / total) * 100) : 0;
    const listaVazia = total === 0;

    const seloProgresso = el("span", {
      classe: "badge-tag badge-premium",
      texto: `${prontos}/${total} (${pct}%)`,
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
      const qtdProntos = listaAtual.filter((i) => estado.bagagemMarcada.has(i.texto)).length;
      const novoPct = qtdTotal > 0 ? Math.round((qtdProntos / qtdTotal) * 100) : 0;
      seloProgresso.textContent = `${qtdProntos}/${qtdTotal} (${novoPct}%)`;
      barraPreenchimento.style.width = `${novoPct}%`;
      barraTrilho.setAttribute("aria-valuenow", String(novoPct));
    };

    const listaUl = el(
      "ul",
      { classe: "grid-bagagem" },
      todos.map(({ texto, extra }) => {
        const input = el("input", { attrs: { type: "checkbox" } });
        input.checked = estado.bagagemMarcada.has(texto);
        input.addEventListener("change", () => {
          if (input.checked) estado.bagagemMarcada.add(texto);
          else estado.bagagemMarcada.delete(texto);
          aoSalvar();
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
            estado.bagagemExtra = estado.bagagemExtra.filter((x) => x !== texto);
            estado.bagagemMarcada.delete(texto);
            aoSalvar();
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
      estado.bagagemExtra.push(limpo);
      estado.bagagemMarcada.add(limpo);
      aoSalvar();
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

    const sumario = el("summary", { classe: "bagagem-sumario" }, [
      el("div", { classe: "bagagem-topo" }, [
        el("h3", { texto: "O que levar na mala" }),
        el("div", { classe: "bagagem-topo-dir" }, [
          listaVazia ? null : seloProgresso,
          el("span", { classe: "bagagem-seta", texto: "▾", attrs: { "aria-hidden": "true" } }),
        ].filter(Boolean)),
      ]),
      listaVazia ? null : barraTrilho,
    ].filter(Boolean));

    const corpoBagagem = el("div", { classe: "bagagem-corpo" }, [
      el("p", { classe: "dica", texto: "Sugestões práticas para o clima da época escolhida e o estilo da sua viagem." }),
      listaVazia
        ? el("p", {
            classe: "estado-vazio-mini",
            texto:
              "Nenhuma sugestão de bagagem veio com este roteiro. Use o campo abaixo para montar sua própria lista — ela fica salva neste navegador.",
          })
        : listaUl,
      el("div", { classe: "form-bagagem-extra" }, [
        el("div", { classe: "input-box" }, [campoNovoItem]),
        btnAdicionar,
      ]),
    ]);

    detalhes.replaceChildren(sumario, corpoBagagem);
    detalhes.open = abertoAtual;
  };

  renderizarConteudoBagagem();
  return detalhes;
}

export function renderizarResultado(resultadoEl, pedido, dados, callbacks, opcoes = { rolar: true }) {
  const { aoSalvar, aoLimpar, aoTentarDeNovo } = callbacks;
  const { roteiro, avisos = [], checklist_bagagem: bagagem = [] } = dados;
  const blocos = [];

  if (!Array.isArray(roteiro.dias) || roteiro.dias.length === 0) {
    renderizarEstadoSemDados(resultadoEl, {
      titulo: "Este roteiro veio sem programação",
      mensagem: `Não recebemos nenhum dia de atividades para “${roteiro.destino || pedido.destino}”. Isso pode acontecer quando o destino é muito específico ou o orçamento é baixo para o período escolhido.`,
      dica: "Você pode gerar de novo, escrever o destino de outro jeito (ex.: “Cidade, País”) ou aumentar o orçamento.",
      acoes: [
        typeof aoTentarDeNovo === "function" ? { rotulo: "Gerar de novo", aoClicar: aoTentarDeNovo, principal: true } : null,
        { rotulo: "Ajustar a viagem", aoClicar: irParaFormulario, principal: typeof aoTentarDeNovo !== "function" },
        typeof aoLimpar === "function" ? { rotulo: "Limpar este roteiro", aoClicar: aoLimpar } : null,
      ],
    });
    if (opcoes.rolar) resultadoEl.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const totalAtividades = roteiro.dias.reduce((soma, dia) => soma + (dia.atividades || []).length, 0);

  const botaoCopiarTexto = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Copiar texto",
    attrs: { type: "button" },
  });
  botaoCopiarTexto.addEventListener("click", async () => {
    if (botaoCopiarTexto.disabled) return;
    botaoCopiarTexto.disabled = true;
    const copiou = await copiarRoteiroComoTexto();
    if (copiou) {
      botaoCopiarTexto.textContent = "Copiado ✓";
    }
    setTimeout(() => {
      botaoCopiarTexto.textContent = "Copiar texto";
      botaoCopiarTexto.disabled = false;
    }, 1800);
  });

  const botaoWhatsApp = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Compartilhar",
    attrs: { type: "button", "aria-label": "Compartilhar roteiro pelo WhatsApp ou aplicativos" },
  });
  botaoWhatsApp.addEventListener("click", compartilharViaWhatsApp);

  const botaoImprimir = el("button", {
    classe: "btn btn-contorno btn-pequeno",
    texto: "Imprimir / PDF",
    attrs: { type: "button" },
  });
  botaoImprimir.addEventListener("click", () => window.print());

  const menuMais = el("details", { classe: "menu-mais" }, [
    el("summary", { classe: "btn btn-contorno btn-pequeno", texto: "Mais ▾" }),
    el("div", { classe: "menu-mais-lista" }, [
      el("button", { classe: "menu-mais-item", texto: "Baixar (.md)", attrs: { type: "button", "data-acao-mais": "baixar" } }),
      el("button", { classe: "menu-mais-item", texto: "Editar viagem", attrs: { type: "button", "data-acao-mais": "editar" } }),
      el("button", { classe: "menu-mais-item perigo", texto: "Limpar roteiro", attrs: { type: "button", "data-acao-mais": "limpar" } }),
    ]),
  ]);

  menuMais.querySelector('[data-acao-mais="baixar"]').addEventListener("click", () => {
    menuMais.open = false;
    baixarMarkdown();
  });
  menuMais.querySelector('[data-acao-mais="editar"]').addEventListener("click", () => {
    menuMais.open = false;
    irParaFormulario();
  });
  menuMais.querySelector('[data-acao-mais="limpar"]').addEventListener("click", () => {
    menuMais.open = false;
    aoLimpar();
  });

  const totalOriginal = calcularOrcamentoTotalSemExclusoes(roteiro);
  const orcInicial = calcularOrcamentoAtivo(pedido, roteiro);

  let diaAtivoAtual = opcoes.diaAtivo ? String(opcoes.diaAtivo) : String(roteiro.dias[0]?.numero || "1");

  const restaurarAtividades = () => {
    estado.atividadesExcluidas = new Set();
    aoSalvar();
    if (estado.ultimoRoteiro) {
      renderizarResultado(
        resultadoEl,
        estado.ultimoRoteiro.pedido,
        estado.ultimoRoteiro.dados,
        callbacks,
        { rolar: false, diaAtivo: diaAtivoAtual }
      );
    }
  };

  const auditoria = el("details", { classe: "auditoria-servidor" }, [
    el("summary", { texto: "✓ Roteiro auditado pelo servidor · ver detalhes técnicos" }),
    el("ul", { classe: "auditoria-lista" }, [
      el("li", { texto: `✓ ${roteiro.dias.length} dia(s) validados` }),
      el("li", { texto: "✓ Totais e categorias recalculados em Python" }),
      el("li", { texto: orcInicial.dentro_do_orcamento ? "✓ Dentro do teto informado" : "⚠ Acima do orçamento informado" }),
      el("li", { texto: dados.corrigido ? "✓ Autocorreção aplicada pelo servidor" : "✓ Aprovado na primeira tentativa" }),
    ]),
  ]);

  const ehExemploPronto = Number(dados.tempo_s) <= 0;
  let faixaExemplo = null;
  if (ehExemploPronto) {
    const btnPersonalizar = el("button", {
      classe: "btn btn-contorno btn-pequeno",
      texto: "Personalizar este destino",
      attrs: { type: "button" },
    });
    btnPersonalizar.addEventListener("click", irParaFormulario);
    faixaExemplo = el("div", { classe: "faixa-exemplo-pronto" }, [
      el("span", { texto: "Roteiro de exemplo pronto — quer mudar dias, época ou orçamento?" }),
      btnPersonalizar,
    ]);
  }

  const acoesTopoEl = el("div", { classe: "acoes-roteiro" }, [botaoCopiarTexto, botaoWhatsApp, botaoImprimir, menuMais]);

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
        acoesTopoEl,
      ]),
      faixaExemplo,
      el("p", { texto: roteiro.resumo }),
      auditoria,
    ].filter(Boolean))
  );

  blocos.push(
    el("aside", { classe: "aviso-estimativa", attrs: { role: "note", "aria-label": "Aviso sobre estimativas" } }, [
      el("p", {
        classe: "aviso-estimativa-texto",
        texto:
          "Estimativas de IA (sem passagens aéreas) — confirme valores e horários reais antes de reservar.",
      }),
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
    painelOrcamento(orcInicial, totalOriginal, restaurarAtividades, totalAtividades),
  ]);
  blocos.push(containerOrcamento);

  if (roteiro.dias.length > 1) {
    blocos.push(
      criarFiltroDeDias(resultadoEl, roteiro.dias, diaAtivoAtual, (novoDia) => {
        diaAtivoAtual = novoDia;
      })
    );
  }

  const blocosDias = roteiro.dias.map((dia) => {
    const card = cartaoDia(dia, roteiro.destino, () => {
      aoSalvar();
      const orcAtualizado = calcularOrcamentoAtivo(pedido, roteiro);
      containerOrcamento.replaceChildren(
        painelOrcamento(orcAtualizado, totalOriginal, restaurarAtividades, totalAtividades)
      );
      const sobra = orcAtualizado.diferenca_brl >= 0
        ? `Restante: ${brl(orcAtualizado.diferenca_brl)}`
        : `Acima do teto: ${brl(Math.abs(orcAtualizado.diferenca_brl))}`;
      mostrarToast(`Orçamento: ${brl(orcAtualizado.total_brl)} (${sobra})`);
    });
    if (roteiro.dias.length > 1 && diaAtivoAtual !== "todos" && String(dia.numero) !== diaAtivoAtual) {
      card.hidden = true;
    }
    return card;
  });
  blocos.push(el("section", { classe: "cartao cartao-dias", attrs: { "aria-label": "Programação dia a dia" } }, blocosDias));

  blocos.push(cartaoBagagem(bagagem, aoSalvar));

  if (Array.isArray(roteiro.dicas_gerais) && roteiro.dicas_gerais.length) {
    blocos.push(
      el("article", { classe: "cartao" }, [
        el("h3", { texto: "Dicas gerais" }),
        el("ul", { classe: "lista-dicas" }, roteiro.dicas_gerais.map((d) => el("li", { texto: d }))),
      ])
    );
  }

  const botaoFixoSalvarCompartilhar = el("button", {
    classe: "btn btn-escuro btn-fixo-compartilhar",
    texto: "Salvar / Compartilhar",
    attrs: { type: "button", "aria-label": "Compartilhar roteiro pelo WhatsApp ou salvar" },
  });
  botaoFixoSalvarCompartilhar.addEventListener("click", compartilharViaWhatsApp);

  const barraFixa = el("div", { classe: "barra-acao-fixa", attrs: { role: "region", "aria-label": "Ação rápida do roteiro" } }, [
    botaoFixoSalvarCompartilhar,
  ]);

  if (typeof IntersectionObserver === "function") {
    barraFixa.hidden = true;
    const observadorAcoes = new IntersectionObserver(
      (entradas) => {
        const topoVisivel = entradas.some((e) => e.isIntersecting);
        barraFixa.hidden = topoVisivel;
      },
      { threshold: 0.1 }
    );
    observadorAcoes.observe(acoesTopoEl);
  }

  blocos.push(barraFixa);

  resultadoEl.replaceChildren(
    el("h2", { classe: "visualmente-oculto", texto: "Resultado", attrs: { id: "titulo-resultado" } }),
    ...blocos
  );
  if (opcoes.rolar) {
    resultadoEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

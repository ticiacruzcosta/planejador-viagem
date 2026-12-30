/* Interações do formulário, validações no navegador, acordeão, teclado móvel e scroll-spy. */

import { brl, el } from "./dom.js";

export function configurarTecladoMovel() {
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

export function configurarAcordeao() {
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
}

export function configurarScrollSpy() {
  return configurarNavegacaoPorAbas();
}

export function configurarNavegacaoPorAbas() {
  const secoes = Array.from(document.querySelectorAll("[data-aba-secao]"));
  const linksAlvo = Array.from(document.querySelectorAll("[data-aba-alvo]"));
  const indicadores = Array.from(document.querySelectorAll(".aba-indicador"));
  if (!secoes.length) {
    return {
      ativarAba: () => {},
      definirIndicadorRoteiro: () => {},
    };
  }

  const MAPA_HASH_ABA = {
    "#topo": "planejador",
    "#planejador": "planejador",
    "#como-funciona": "como-funciona",
    "#destinos-populares": "destinos",
    "#resultado": "resultado",
    "#duvidas": "duvidas",
  };
  const MAPA_ABA_HASH = {
    planejador: "#planejador",
    "como-funciona": "#como-funciona",
    destinos: "#destinos-populares",
    resultado: "#resultado",
    duvidas: "#duvidas",
  };

  let abaAtual = "planejador";

  const prefereMovimentoReduzido = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const ativarAba = (chave, { atualizarHash = true, rolar = true } = {}) => {
    const alvo = MAPA_ABA_HASH[chave] ? chave : "planejador";
    abaAtual = alvo;

    for (const secao of secoes) {
      const visivel = secao.getAttribute("data-aba-secao") === alvo;
      secao.hidden = !visivel;
    }

    for (const link of linksAlvo) {
      const ativo = link.getAttribute("data-aba-alvo") === alvo;
      if (link.classList.contains("btn") || link.classList.contains("marca")) continue;
      link.classList.toggle("nav-ativo", ativo);
      if (ativo) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }

    const barraFixa = document.querySelector(".barra-acao-fixa");
    if (barraFixa && alvo !== "resultado") {
      barraFixa.hidden = true;
    }

    const ctaFinal = document.querySelector(".cta-final");
    if (ctaFinal) {
      ctaFinal.hidden = alvo === "planejador" || alvo === "resultado";
    }

    if (atualizarHash && typeof window !== "undefined") {
      const hashDesejado = MAPA_ABA_HASH[alvo];
      if (window.location.hash !== hashDesejado) {
        window.history.pushState(null, "", hashDesejado);
      }
    }

    if (rolar && typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
    }
  };

  const irParaSecaoPlanejador = ({ focarSecao = false } = {}) => {
    ativarAba("planejador", { atualizarHash: true, rolar: false });
    const formEl = document.getElementById("form-roteiro");
    const toggleBtn = document.getElementById("toggle-formulario");
    if (formEl && formEl.hidden) {
      formEl.hidden = false;
      if (toggleBtn) {
        toggleBtn.setAttribute("aria-expanded", "true");
        toggleBtn.textContent = "Recolher formulário";
      }
    }
    const secaoPlanejador = document.getElementById("planejador");
    if (secaoPlanejador) {
      secaoPlanejador.scrollIntoView({
        behavior: prefereMovimentoReduzido() ? "auto" : "smooth",
        block: "start",
      });
      if (focarSecao) {
        secaoPlanejador.focus({ preventScroll: true });
      }
    }
  };

  const sincronizarComHash = ({ rolar = false } = {}) => {
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    const chave = MAPA_HASH_ABA[hash] || "planejador";
    ativarAba(chave, { atualizarHash: false, rolar });
  };

  for (const link of linksAlvo) {
    link.addEventListener("click", (ev) => {
      const alvo = link.getAttribute("data-aba-alvo");
      if (!alvo) return;
      ev.preventDefault();
      ativarAba(alvo, { atualizarHash: true, rolar: true });
    });
  }

  for (const linkInterno of document.querySelectorAll('a[href^="#"]:not([data-aba-alvo])')) {
    linkInterno.addEventListener("click", (ev) => {
      const hash = linkInterno.getAttribute("href");
      if (hash === "#topo") {
        ev.preventDefault();
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: prefereMovimentoReduzido() ? "auto" : "smooth" });
        }
        return;
      }
      if (hash === "#planejador") {
        ev.preventDefault();
        irParaSecaoPlanejador({ focarSecao: linkInterno.classList.contains("pular") });
        return;
      }
      const alvo = MAPA_HASH_ABA[hash];
      if (!alvo) return;
      ev.preventDefault();
      ativarAba(alvo, { atualizarHash: true, rolar: true });
    });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("hashchange", () => sincronizarComHash({ rolar: true }));
    sincronizarComHash({ rolar: false });
  } else {
    ativarAba("planejador", { atualizarHash: false, rolar: false });
  }

  return {
    ativarAba,
    abaAtual: () => abaAtual,
    definirIndicadorRoteiro: (temRoteiro) => {
      for (const ind of indicadores) {
        ind.hidden = !temRoteiro;
      }
    },
  };
}

export function criarControladorFormulario(refs) {
  const {
    form,
    formHeroRapido,
    heroDestinoInput,
    observacoes,
    contadorObs,
    toggleObservacoes,
    caixaObservacoes,
    toggleFormulario,
    resumoDiaria,
    caixaErro,
    atalhosRapidos,
  } = refs;

  const definirFormularioRecolhido = (recolhido) => {
    if (!toggleFormulario || !form) return;
    form.hidden = recolhido;
    toggleFormulario.setAttribute("aria-expanded", String(!recolhido));
    toggleFormulario.textContent = recolhido ? "Editar viagem" : "Recolher formulário";
  };

  const mostrarToggleFormulario = (visivel) => {
    if (!toggleFormulario) return;
    toggleFormulario.hidden = !visivel;
    if (!visivel) definirFormularioRecolhido(false);
  };

  const definirObservacoesAbertas = (aberta) => {
    if (!toggleObservacoes || !caixaObservacoes) return;
    caixaObservacoes.hidden = !aberta;
    toggleObservacoes.setAttribute("aria-expanded", String(aberta));
    const rotulo = toggleObservacoes.querySelector("span");
    if (rotulo) {
      rotulo.textContent = aberta ? "Ocultar observações opcionais" : "Adicionar observações opcionais";
    }
  };

  const sincronizarBotoesLimpar = () => {
    for (const btn of document.querySelectorAll(".btn-limpar-campo")) {
      const campo = document.getElementById(btn.dataset.limpar || "");
      if (campo) {
        btn.hidden = campo.value.trim().length === 0;
      }
    }
  };

  const sincronizarSteppers = () => {
    for (const btn of document.querySelectorAll(".btn-stepper")) {
      const campo = document.getElementById(btn.dataset.stepper || "");
      if (!campo) continue;
      const passo = Number(btn.dataset.passo) || 1;
      const min = Number(campo.min) || 1;
      const max = Number(campo.max) || 99;
      const atual = Number(campo.value);
      const invalido = !Number.isFinite(atual) || campo.value.trim() === "";
      btn.disabled = !invalido && ((passo < 0 && atual <= min) || (passo > 0 && atual >= max));
    }
  };

  const sincronizarChipsAtivos = () => {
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
  };

  const campoEstaValido = (input) => {
    const valor = input.value.trim();
    if (input.id === "destino" || input.id === "epoca") return valor.length >= 2;
    const num = Number(valor);
    if (input.id === "dias") return Number.isInteger(num) && num >= 1 && num <= 14;
    if (input.id === "viajantes") return Number.isInteger(num) && num >= 1 && num <= 10;
    if (input.id === "orcamento_brl") return Number.isFinite(num) && num >= 100 && num <= 1_000_000;
    return false;
  };

  const atualizarChecksDosCampos = () => {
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
  };

  const atualizarResumoDiaria = () => {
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
  };

  const preencherFormulario = (pedido) => {
    document.getElementById("destino").value = pedido.destino || "";
    document.getElementById("dias").value = String(pedido.dias || 3);
    document.getElementById("viajantes").value = String(pedido.viajantes || 2);
    document.getElementById("orcamento_brl").value = String(pedido.orcamento_brl || 3600);
    document.getElementById("epoca").value = pedido.epoca || "";
    observacoes.value = pedido.observacoes || "";
    contadorObs.textContent = `${observacoes.value.length}/300`;
    definirObservacoesAbertas(observacoes.value.trim().length > 0);
    sincronizarBotoesLimpar();
    sincronizarSteppers();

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
  };

  const lerFormulario = () => {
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
  };

  const limparErroDoCampo = (nome) => {
    const alvo = document.getElementById(nome);
    if (alvo) alvo.removeAttribute("aria-invalid");
    const erroInline = document.getElementById(`erro-${nome}`);
    if (erroInline) {
      erroInline.textContent = "";
      erroInline.hidden = true;
    }
  };

  const limparMarcacoesDeErro = () => {
    for (const item of form.querySelectorAll("[aria-invalid]")) {
      item.removeAttribute("aria-invalid");
    }
    for (const msg of form.querySelectorAll(".campo-erro")) {
      msg.textContent = "";
      msg.hidden = true;
    }
  };

  const marcarCampo = (nome, mensagem = "") => {
    const alvo = document.getElementById(nome);
    if (alvo) {
      alvo.setAttribute("aria-invalid", "true");
      const grupo = alvo.closest(".campo-mindora");
      if (grupo) grupo.removeAttribute("data-valido");
    }
    const erroInline = document.getElementById(`erro-${nome}`);
    if (erroInline && mensagem) {
      erroInline.textContent = mensagem;
      erroInline.hidden = false;
    }
    return alvo;
  };

  const focarPrimeiroErro = () => {
    definirFormularioRecolhido(false);
    const primeiroInvalido = form.querySelector('[aria-invalid="true"]');
    if (!primeiroInvalido) return;
    const alvoFoco =
      primeiroInvalido instanceof HTMLFieldSetElement
        ? primeiroInvalido.querySelector("input, button, select, textarea") || primeiroInvalido
        : primeiroInvalido;

    const prefereMovimentoReduzido =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alvoFoco.scrollIntoView({ behavior: prefereMovimentoReduzido ? "auto" : "smooth", block: "center" });
    alvoFoco.focus({ preventScroll: true });
  };

  const validarNoNavegador = (pedido) => {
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
  };

  const mostrarErro = (mensagem, itens = [], opcoes = {}) => {
    const filhos = [];
    if (opcoes.titulo) {
      filhos.push(el("p", { classe: "alerta-titulo", texto: opcoes.titulo }));
    }
    filhos.push(el("p", { classe: "alerta-mensagem", texto: mensagem }));
    if (itens.length) {
      filhos.push(el("ul", {}, itens.map((t) => el("li", { texto: t }))));
    }

    const botoesAcao = [];
    if (typeof opcoes.aoTentarDeNovo === "function") {
      const btnTentar = el("button", {
        classe: "btn btn-escuro btn-pequeno btn-tentar-novamente",
        texto: "Tentar de novo",
        attrs: { type: "button" },
      });
      btnTentar.addEventListener("click", () => opcoes.aoTentarDeNovo());
      botoesAcao.push(btnTentar);
    }
    if (opcoes.acaoSecundaria && typeof opcoes.acaoSecundaria.aoClicar === "function") {
      const btnSecundario = el("button", {
        classe: "btn btn-contorno btn-pequeno",
        texto: opcoes.acaoSecundaria.rotulo,
        attrs: { type: "button" },
      });
      btnSecundario.addEventListener("click", () => opcoes.acaoSecundaria.aoClicar());
      botoesAcao.push(btnSecundario);
    }
    if (botoesAcao.length) {
      filhos.push(el("div", { classe: "alerta-acoes" }, botoesAcao));
    }

    caixaErro.replaceChildren(...filhos);
    caixaErro.className = `alerta alerta-${opcoes.variante || "erro"}`;
    caixaErro.dataset.tipo = opcoes.tipo || "";
    caixaErro.hidden = false;
    if (opcoes.focar !== false) caixaErro.focus();
  };

  const esconderErro = () => {
    caixaErro.hidden = true;
    caixaErro.dataset.tipo = "";
    caixaErro.replaceChildren();
  };

  const tipoErroAtual = () => (caixaErro.hidden ? "" : caixaErro.dataset.tipo || "");

  /* Ligação dos eventos de formulário */
  observacoes.addEventListener("input", () => {
    contadorObs.textContent = `${observacoes.value.length}/300`;
  });

  if (toggleObservacoes && caixaObservacoes) {
    toggleObservacoes.addEventListener("click", () => {
      const abrir = caixaObservacoes.hidden;
      definirObservacoesAbertas(abrir);
      if (abrir) observacoes.focus();
    });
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
      sincronizarSteppers();
    });
  }

  for (const idStepper of ["dias", "viajantes"]) {
    const campo = document.getElementById(idStepper);
    if (!campo) continue;
    campo.addEventListener("input", sincronizarSteppers);
    campo.addEventListener("blur", () => {
      const min = Number(campo.min) || 1;
      const max = Number(campo.max) || 99;
      const bruto = Number.parseInt(campo.value, 10);
      if (Number.isFinite(bruto)) {
        campo.value = String(Math.min(max, Math.max(min, bruto)));
        campo.dispatchEvent(new Event("input", { bubbles: true }));
      }
      sincronizarSteppers();
    });
  }

  if (toggleFormulario) {
    toggleFormulario.addEventListener("click", () => {
      definirFormularioRecolhido(!form.hidden);
    });
  }

  const inputOrcamento = document.getElementById("orcamento_brl");
  if (inputOrcamento) {
    inputOrcamento.addEventListener("input", () => {
      sincronizarChipsAtivos();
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

  for (const id of ["destino", "dias", "viajantes", "orcamento_brl", "epoca"]) {
    const input = document.getElementById(id);
    if (input) {
      const marcarTocado = () => {
        const grupo = input.closest(".campo-mindora");
        if (grupo) grupo.setAttribute("data-tocado", "true");
        if (campoEstaValido(input)) limparErroDoCampo(id);
        atualizarChecksDosCampos();
      };
      input.addEventListener("input", marcarTocado);
      input.addEventListener("blur", marcarTocado);
    }
  }

  for (const fieldsetId of ["interesses", "ritmo"]) {
    const fs = document.getElementById(fieldsetId);
    if (fs) {
      fs.addEventListener("change", () => limparErroDoCampo(fieldsetId));
    }
  }

  if (formHeroRapido && heroDestinoInput) {
    const dicaHeroEpoca = document.getElementById("dica-hero-epoca");
    const campoEpocaEl = document.getElementById("epoca");
    if (campoEpocaEl && dicaHeroEpoca) {
      campoEpocaEl.addEventListener("input", () => {
        if (campoEpocaEl.value.trim().length > 0) dicaHeroEpoca.hidden = true;
      });
    }

    formHeroRapido.addEventListener("submit", (ev) => {
      ev.preventDefault();
      definirFormularioRecolhido(false);
      const valor = heroDestinoInput.value.trim();
      const campoDestino = document.getElementById("destino");
      const campoEpoca = document.getElementById("epoca");
      const secaoPlanejador = document.getElementById("planejador");
      if (campoDestino && valor) {
        campoDestino.value = valor;
        campoDestino.dispatchEvent(new Event("input", { bubbles: true }));
        if (dicaHeroEpoca && (!campoEpoca || campoEpoca.value.trim().length < 2)) {
          dicaHeroEpoca.hidden = false;
        }
      }
      if (secaoPlanejador) {
        const prefereMovimentoReduzido =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        secaoPlanejador.scrollIntoView({ behavior: prefereMovimentoReduzido ? "auto" : "smooth", block: "start" });
      }
      setTimeout(() => {
        if (valor && campoEpoca) campoEpoca.focus();
        else if (campoDestino) campoDestino.focus();
      }, 280);
    });
  }

  for (const id of ["dias", "viajantes", "orcamento_brl"]) {
    document.getElementById(id).addEventListener("input", atualizarResumoDiaria);
  }

  atualizarResumoDiaria();
  atualizarChecksDosCampos();
  sincronizarChipsAtivos();
  sincronizarSteppers();

  return {
    preencherFormulario,
    lerFormulario,
    limparMarcacoesDeErro,
    marcarCampo,
    focarPrimeiroErro,
    definirFormularioRecolhido,
    mostrarToggleFormulario,
    validarNoNavegador,
    mostrarErro,
    esconderErro,
    tipoErroAtual,
    sincronizarChipsAtivos,
  };
}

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

export function criarControladorFormulario(refs) {
  const {
    form,
    formHeroRapido,
    heroDestinoInput,
    observacoes,
    contadorObs,
    toggleObservacoes,
    caixaObservacoes,
    sliderOrcamento,
    resumoDiaria,
    caixaErro,
    atalhosRapidos,
  } = refs;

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

  const sincronizarSliderOrcamento = (valor) => {
    if (!sliderOrcamento) return;
    const num = Number(valor);
    if (!Number.isFinite(num)) return;
    const min = Number(sliderOrcamento.min) || 500;
    const max = Number(sliderOrcamento.max) || 20000;
    sliderOrcamento.value = String(Math.min(max, Math.max(min, Math.round(num))));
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

  const limparMarcacoesDeErro = () => {
    for (const item of form.querySelectorAll("[aria-invalid]")) {
      item.removeAttribute("aria-invalid");
    }
  };

  const marcarCampo = (nome) => {
    const alvo = document.getElementById(nome);
    if (alvo) {
      alvo.setAttribute("aria-invalid", "true");
      const grupo = alvo.closest(".campo-mindora");
      if (grupo) grupo.removeAttribute("data-valido");
    }
    return alvo;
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
    });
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

  for (const id of ["dias", "viajantes", "orcamento_brl"]) {
    document.getElementById(id).addEventListener("input", atualizarResumoDiaria);
  }

  atualizarResumoDiaria();
  atualizarChecksDosCampos();
  sincronizarChipsAtivos();

  return {
    preencherFormulario,
    lerFormulario,
    limparMarcacoesDeErro,
    marcarCampo,
    validarNoNavegador,
    mostrarErro,
    esconderErro,
    tipoErroAtual,
    sincronizarChipsAtivos,
  };
}

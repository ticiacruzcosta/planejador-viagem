"""Interface em Streamlit para o Planejador de Viagem com IA.

Acabamento de produção:
- Reutiliza todo o núcleo `app/` (validação Pydantic, Gemini estruturado, somas em código,
  auditoria de dias/ritmo/110% e checklist de bagagem).
- Tokens CSS adaptáveis a Modo Claro e Modo Escuro (`prefers-color-scheme` e variáveis do tema).
- Trava contra cliques concorrentes e deduplicação de pedidos repetidos na sessão.
- Skeleton UI durante a geração, cache instantâneo de exemplos, estado vazio inicial,
  mensagens de erro humanas (sem expor nomes de variáveis internas) e tipografia sem emojis em botões/títulos.
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from urllib.parse import quote_plus
import uuid

import streamlit as st
from dotenv import load_dotenv
from pydantic import ValidationError

from app.cliente_ia import ClienteGemini, ErroIA
from app.config import Config
from app.exemplo import obter_exemplo
from app.planejador import gerar_roteiro
from app.rate_limit import LimitadorDeTaxa
from app.schemas import PedidoRoteiro, RespostaRoteiro
from app.verificacao import formatar_brl

load_dotenv()

PASTA_STATIC = Path(__file__).resolve().parent / "static"

st.set_page_config(
    page_title="Voyage IA — Planejador de Viagem",
    layout="wide",
)

# Tokens centralizados e compatíveis com Modo Claro e Modo Escuro
st.markdown(
    """
    <style>
      :root {
        --v-bg-card: var(--secondary-background-color, #FFFFFF);
        --v-text: var(--text-color, #1A2332);
        --v-muted: rgba(100, 116, 139, 0.95);
        --v-border: rgba(148, 163, 184, 0.28);
        --v-accent: #C2410C;
        --v-badge-new-bg: rgba(244, 114, 182, 0.16);
        --v-badge-new-fg: #BE185D;
        --v-badge-pop-bg: rgba(59, 130, 246, 0.14);
        --v-badge-pop-fg: #1D4ED8;
        --v-badge-ok-bg: rgba(46, 125, 107, 0.16);
        --v-badge-ok-fg: #2E7D6B;
        --v-skel-a: rgba(148, 163, 184, 0.18);
        --v-skel-b: rgba(148, 163, 184, 0.32);
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --v-muted: rgba(203, 213, 225, 0.85);
          --v-accent: #F59E0B;
          --v-badge-new-fg: #FBCFE8;
          --v-badge-pop-fg: #BFDBFE;
          --v-badge-ok-fg: #6EE7B7;
        }
      }
      .block-container { padding-top: 2rem; padding-bottom: 4rem; max-width: 1180px; }
      .mindora-hero {
        background: var(--v-bg-card);
        border: 1px solid var(--v-border);
        border-radius: 24px;
        padding: 2rem;
        margin-bottom: 1.5rem;
      }
      .mindora-badges { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.75rem; }
      .m-badge {
        display: inline-block;
        font-size: 0.75rem;
        font-weight: 700;
        padding: 0.25rem 0.75rem;
        border-radius: 999px;
      }
      .m-badge-new { background: var(--v-badge-new-bg); color: var(--v-badge-new-fg); }
      .m-badge-pop { background: var(--v-badge-pop-bg); color: var(--v-badge-pop-fg); }
      .m-badge-sage { background: var(--v-badge-ok-bg); color: var(--v-badge-ok-fg); }
      .mindora-title {
        font-size: clamp(2rem, 3.8vw, 2.85rem);
        font-weight: 700;
        color: var(--v-text);
        line-height: 1.18;
        margin: 0.25rem 0 0.75rem;
      }
      .mindora-title em {
        font-family: Georgia, "Times New Roman", serif;
        font-style: italic;
        color: var(--v-accent);
      }
      .mindora-sub {
        color: var(--v-muted);
        font-size: 1rem;
        line-height: 1.6;
        margin-bottom: 1.25rem;
      }
      .trusted-box {
        border-top: 1px solid var(--v-border);
        padding-top: 1rem;
        margin-top: 1rem;
      }
      .trusted-caption { font-size: 0.8125rem; color: var(--v-muted); margin-bottom: 0.5rem; display: block; }
      .trusted-pills { display: flex; flex-wrap: wrap; gap: 0.5rem; }
      .trusted-pill {
        background: var(--v-bg-card);
        border: 1px solid var(--v-border);
        border-radius: 8px;
        padding: 0.25rem 0.75rem;
        font-size: 0.8125rem;
        font-weight: 600;
        color: var(--v-text);
      }
      .vazio-card {
        background: var(--v-bg-card);
        border: 1px solid var(--v-border);
        border-radius: 24px;
        padding: 2rem;
        margin-top: 1rem;
      }
      .skel-box {
        height: 4.5rem;
        border-radius: 16px;
        margin-bottom: 0.75rem;
        background: linear-gradient(90deg, var(--v-skel-a) 25%, var(--v-skel-b) 50%, var(--v-skel-a) 75%);
        background-size: 200% 100%;
        animation: skel 1.4s ease-in-out infinite;
      }
      @keyframes skel {
        0% { background-position: 200% 0; }
        100% { background-position: -200% 0; }
      }
      div.stButton > button, div.stFormSubmitButton > button, div.stDownloadButton > button {
        min-height: 2.75rem !important;
        border-radius: 999px !important;
        font-weight: 600 !important;
        font-size: 0.9375rem !important;
        padding: 0.5rem 1.25rem !important;
      }
    </style>
    """,
    unsafe_allow_html=True,
)

ROTULOS_PERIODO = {"manha": "Manhã", "tarde": "Tarde", "noite": "Noite"}
ROTULOS_CATEGORIA = {
  "hospedagem": "Hospedagem",
  "passeio": "Passeios",
  "refeicao": "Refeições",
  "transporte": "Transporte",
}
INTERESSES_OPCOES = [
    "cultura",
    "historia",
    "gastronomia",
    "natureza",
    "praia",
    "aventura",
    "compras",
    "vida noturna",
    "arte",
    "familia",
]
NOMES_CAMPOS = {
    "destino": "Destino",
    "dias": "Dias",
    "viajantes": "Viajantes",
    "orcamento_brl": "Orçamento",
    "epoca": "Época da viagem",
    "interesses": "Interesses",
    "ritmo": "Ritmo",
    "observacoes": "Observações",
}


def _obter_config() -> Config:
    try:
        for chave in ("GEMINI_API_KEY", "GEMINI_MODEL", "RATE_LIMIT_MAX", "RATE_LIMIT_WINDOW", "DAILY_LIMIT"):
            if chave in st.secrets and not os.getenv(chave):
                os.environ[chave] = str(st.secrets[chave])
    except Exception:
        pass
    return Config.do_ambiente()


@st.cache_resource
def _obter_limitador() -> LimitadorDeTaxa:
    cfg = _obter_config()
    return LimitadorDeTaxa(cfg.rate_limit_max, cfg.rate_limit_janela_s, cfg.limite_diario)


@st.cache_data(show_spinner=False)
def _exemplo_em_cache(chave: str) -> tuple[dict, dict]:
    pedido, resposta = obter_exemplo(chave)
    return pedido.model_dump(), resposta.model_dump()


def _carregar_exemplo(chave: str) -> tuple[PedidoRoteiro, RespostaRoteiro]:
    p_dict, r_dict = _exemplo_em_cache(chave)
    return PedidoRoteiro.model_validate(p_dict), RespostaRoteiro.model_validate(r_dict)


def _formatar_erros_validacao(erro: ValidationError) -> str:
    partes = []
    for item in erro.errors():
        loc = [str(p) for p in item.get("loc", [])]
        campo = NOMES_CAMPOS.get(loc[0], "Formulário") if loc else "Formulário"
        partes.append(campo)
    unicos = ", ".join(dict.fromkeys(partes))
    return f"Revise os seguintes campos antes de continuar: {unicos}."


def _gerar_markdown(pedido: PedidoRoteiro, dados: RespostaRoteiro) -> str:
    r = dados.roteiro
    orc = dados.orcamento
    linhas = [
        f"# Roteiro: {r.destino}",
        "",
        f"- **Dias:** {pedido.dias} · **Viajantes:** {pedido.viajantes} · **Ritmo:** {pedido.ritmo} · **Época:** {pedido.epoca}",
        f"- **Interesses:** {', '.join(pedido.interesses)}",
        "",
        r.resumo,
        "",
        "> Os preços são estimativas geradas por IA e podem variar. O orçamento não inclui passagens de ida e volta.",
        "",
        "## Orçamento",
        "",
        "| Item | Valor |",
        "|---|---|",
        f"| Orçamento informado | {formatar_brl(orc.orcamento_brl)} |",
        f"| Total estimado | {formatar_brl(orc.total_brl)} |",
        f"| Por pessoa/dia | {formatar_brl(orc.por_pessoa_dia_brl)} |",
        f"| Hospedagem | {formatar_brl(orc.por_categoria.hospedagem)} |",
        f"| Passeios | {formatar_brl(orc.por_categoria.passeio)} |",
        f"| Refeições | {formatar_brl(orc.por_categoria.refeicao)} |",
        f"| Transporte | {formatar_brl(orc.por_categoria.transporte)} |",
        "",
    ]
    for dia in r.dias:
        subtotal = dia.hospedagem_brl + sum(a.custo_brl for a in dia.atividades)
        linhas.extend([
            f"## Dia {dia.numero} — {dia.titulo}",
            "",
            f"*Hospedagem:* {formatar_brl(dia.hospedagem_brl)} · *Total do dia:* {formatar_brl(subtotal)}",
            "",
        ])
        for periodo in ("manha", "tarde", "noite"):
            atividades = [a for a in dia.atividades if a.periodo == periodo]
            if not atividades:
                continue
            linhas.extend([f"### {ROTULOS_PERIODO[periodo]}", ""])
            for a in atividades:
                linhas.append(f"- **{a.nome}** ({a.categoria}, {formatar_brl(a.custo_brl)}): {a.descricao}")
            linhas.append("")
        if dia.dica_do_dia:
            linhas.extend([f"> Dica do dia: {dia.dica_do_dia}", ""])
    if dados.checklist_bagagem:
        linhas.extend(["## Checklist de bagagem", "", *[f"- [ ] {i}" for i in dados.checklist_bagagem], ""])
    if r.dicas_gerais:
        linhas.extend(["## Dicas gerais", "", *[f"- {d}" for d in r.dicas_gerais], ""])
    return "\n".join(linhas)


# Estado inicial da sessão
if "cliente_id" not in st.session_state:
    st.session_state.cliente_id = uuid.uuid4().hex
if "gerando" not in st.session_state:
    st.session_state.gerando = False
if "cache_roteiros_ia" not in st.session_state:
    st.session_state.cache_roteiros_ia = {}
if "preset" not in st.session_state:
    st.session_state.preset = {
        "destino": "Lisboa, Portugal",
        "dias": 3,
        "viajantes": 2,
        "orcamento_brl": 3600.0,
        "epoca": "outubro (outono)",
        "interesses": ["cultura", "historia", "gastronomia"],
        "ritmo": "moderado",
        "observacoes": "Queremos andar no Elétrico 28 e provar pastéis de nata.",
    }

# ---------------------------------------------------------------------------
# HERO SPLIT-SCREEN
# ---------------------------------------------------------------------------
hero_esq, hero_dir = st.columns([1.15, 0.85], gap="large")
with hero_esq:
    st.markdown(
        """
        <div class="mindora-hero">
          <div class="mindora-badges">
            <span class="m-badge m-badge-new">IA Aplicada · Portfólio</span>
            <span class="m-badge m-badge-pop">Saída Estruturada JSON</span>
            <span class="m-badge m-badge-sage">Orçamento Auditado</span>
          </div>
          <h1 class="mindora-title">Viaje mais, planeje com <em>precisão</em></h1>
          <p class="mindora-sub">
            Informe destino, dias, grupo e orçamento. O <strong>Google Gemini</strong> sugere o roteiro dia a dia e o nosso servidor Python soma os custos, confere o limite de 110% e valida o ritmo sem confiar na matemática da IA.
          </p>
          <div class="trusted-box">
            <span class="trusted-caption">Construído com arquitetura auditada:</span>
            <div class="trusted-pills">
              <span class="trusted-pill">Python + FastAPI</span>
              <span class="trusted-pill">Google Gemini SDK</span>
              <span class="trusted-pill">Pydantic v2</span>
              <span class="trusted-pill">Pytest</span>
            </div>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )
with hero_dir:
    svg_hero = PASTA_STATIC / "hero-viagem.svg"
    if svg_hero.exists():
        st.image(str(svg_hero), use_container_width=True)

# ---------------------------------------------------------------------------
# Destinos Populares (resultado instantâneo via cache)
# ---------------------------------------------------------------------------
st.subheader("Destinos Populares (carregamento imediato)")
col_p1, col_p2, col_p3 = st.columns(3)
with col_p1:
    img_lisboa = PASTA_STATIC / "destino-lisboa.svg"
    if img_lisboa.exists():
        st.image(str(img_lisboa), use_container_width=True)
    if st.button("Lisboa, Portugal · 3 dias · R$ 3.600", disabled=st.session_state.gerando, use_container_width=True):
        p, r = _carregar_exemplo("lisboa")
        st.session_state.preset = p.model_dump()
        st.session_state.resultado = (p, r)
with col_p2:
    img_chapada = PASTA_STATIC / "destino-chapada.svg"
    if img_chapada.exists():
        st.image(str(img_chapada), use_container_width=True)
    if st.button("Chapada Diamantina · 3 dias · R$ 2.800", disabled=st.session_state.gerando, use_container_width=True):
        p, r = _carregar_exemplo("chapada")
        st.session_state.preset = p.model_dump()
        st.session_state.resultado = (p, r)
with col_p3:
    img_gramado = PASTA_STATIC / "destino-gramado.svg"
    if img_gramado.exists():
        st.image(str(img_gramado), use_container_width=True)
    if st.button("Gramado e Serra · 3 dias · R$ 3.000", disabled=st.session_state.gerando, use_container_width=True):
        p, r = _carregar_exemplo("gramado")
        st.session_state.preset = p.model_dump()
        st.session_state.resultado = (p, r)

# ---------------------------------------------------------------------------
# Formulário principal
# ---------------------------------------------------------------------------
st.subheader("Configure sua próxima viagem")
preset = st.session_state.preset
with st.form("form_roteiro"):
    c1, c2, c3, c4, c5 = st.columns([2.2, 1, 1, 1.4, 1.6])
    destino = c1.text_input("Destino", value=preset["destino"], max_chars=80)
    dias = int(c2.number_input("Dias (1–14)", min_value=1, max_value=14, value=int(preset["dias"]), step=1))
    viajantes = int(c3.number_input("Viajantes (1–10)", min_value=1, max_value=10, value=int(preset["viajantes"]), step=1))
    orcamento_brl = float(
        c4.number_input("Orçamento total (R$)", min_value=100.0, max_value=1_000_000.0, value=float(preset["orcamento_brl"]), step=100.0)
    )
    epoca = c5.text_input("Época da viagem", value=preset["epoca"], max_chars=40)

    c6, c7 = st.columns([1.8, 1.2])
    interesses = c6.multiselect("Interesses (escolha pelo menos 1)", INTERESSES_OPCOES, default=preset["interesses"])
    ritmo = c7.radio(
        "Qual o ritmo da sua viagem?",
        options=["tranquilo", "moderado", "intenso"],
        format_func=lambda x: {
            "tranquilo": "Tranquilo (2–3/dia)",
            "moderado": "Moderado (3–4/dia)",
            "intenso": "Intenso (5–6/dia)",
        }[x],
        index=["tranquilo", "moderado", "intenso"].index(preset["ritmo"]),
        horizontal=True,
    )
    observacoes = st.text_area("Observações (opcional, máx. 300 caracteres)", value=preset["observacoes"], max_chars=300)

    media_diaria = orcamento_brl / (dias * viajantes)
    st.caption(
        f"Equivale a **{formatar_brl(media_diaria)} por pessoa/dia** · "
        "Cobre hospedagem, alimentação, passeios e transporte local (não inclui passagens de ida e volta)."
    )

    b1, b2 = st.columns([1.8, 1.2])
    enviar_ia = b1.form_submit_button(
        "Gerar roteiro com IA",
        type="primary",
        disabled=st.session_state.gerando,
        use_container_width=True,
    )
    ver_exemplo = b2.form_submit_button(
        "Carregar roteiro de exemplo",
        disabled=st.session_state.gerando,
        use_container_width=True,
    )

palco_esqueleto = st.empty()

if ver_exemplo and not st.session_state.gerando:
    p, r = _carregar_exemplo(destino)
    st.session_state.resultado = (p, r)

if enviar_ia and not st.session_state.gerando:
    try:
        pedido_validado = PedidoRoteiro(
            destino=destino,
            dias=dias,
            viajantes=viajantes,
            orcamento_brl=orcamento_brl,
            epoca=epoca,
            interesses=interesses,
            ritmo=ritmo,
            observacoes=observacoes,
        )
    except ValidationError as erro:
        st.error(_formatar_erros_validacao(erro))
    else:
        chave_pedido = pedido_validado.model_dump_json()
        if chave_pedido in st.session_state.cache_roteiros_ia:
            st.session_state.resultado = st.session_state.cache_roteiros_ia[chave_pedido]
        else:
            cfg = _obter_config()
            if not cfg.gemini_api_key:
                st.info(
                    "A geração ao vivo por IA não está habilitada neste ambiente de demonstração. "
                    "Carregamos um roteiro completo calculado pelo servidor para você explorar o painel."
                )
                st.session_state.resultado = _carregar_exemplo(pedido_validado.destino)
            else:
                permissao = _obter_limitador().tentar_consumir(st.session_state.cliente_id)
                if not permissao.permitido:
                    st.error("Você atingiu o limite temporário de pedidos. Aguarde alguns minutos ou explore um roteiro de exemplo.")
                else:
                    st.session_state.gerando = True
                    palco_esqueleto.markdown(
                        """
                        <div class="vazio-card">
                          <p><strong>Gerando roteiro personalizado e conferindo o orçamento...</strong></p>
                          <div class="skel-box"></div>
                          <div class="skel-box"></div>
                        </div>
                        """,
                        unsafe_allow_html=True,
                    )
                    try:
                        cliente = ClienteGemini(cfg.gemini_api_key, cfg.gemini_model, cfg.timeout_ia_s)
                        resposta = asyncio.run(gerar_roteiro(pedido_validado, cliente))
                        par = (pedido_validado, resposta)
                        st.session_state.cache_roteiros_ia[chave_pedido] = par
                        st.session_state.resultado = par
                    except ErroIA:
                        st.error("Não foi possível gerar o roteiro agora. Aguarde alguns instantes e tente novamente.")
                    finally:
                        st.session_state.gerando = False
                        palco_esqueleto.empty()

# ---------------------------------------------------------------------------
# Exibição do resultado (com estado vazio inicial)
# ---------------------------------------------------------------------------
if "resultado" in st.session_state:
    pedido_atual, dados_atuais = st.session_state.resultado
    roteiro = dados_atuais.roteiro
    orc = dados_atuais.orcamento

    st.divider()
    topo1, topo2, topo3 = st.columns([2.6, 1, 0.7])
    with topo1:
        st.header(f"Roteiro: {roteiro.destino}")
        selo_tempo = (
            "Exemplo auditado pelo servidor"
            if dados_atuais.tempo_s <= 0
            else (
                f"Autocorrigido na {dados_atuais.tentativas}ª tentativa · {dados_atuais.tempo_s:.2f}s"
                if dados_atuais.corrigido or dados_atuais.tentativas > 1
                else f"Auditado na 1ª tentativa · {dados_atuais.tempo_s:.2f}s"
            )
        )
        st.write(
            f"**{pedido_atual.dias} dia(s)** · **{pedido_atual.viajantes} viajante(s)** · "
            f"ritmo **{pedido_atual.ritmo}** · **{pedido_atual.epoca}** · `{selo_tempo}`"
        )
        st.write(roteiro.resumo)
    with topo2:
        st.download_button(
            "Baixar Markdown (.md)",
            data=_gerar_markdown(pedido_atual, dados_atuais),
            file_name="roteiro-viagem.md",
            mime="text/markdown",
            use_container_width=True,
        )
    with topo3:
        if st.button("Limpar", use_container_width=True):
            del st.session_state["resultado"]
            st.rerun()

    if dados_atuais.avisos:
        for aviso in dados_atuais.avisos:
            st.warning(f"Verificação do servidor: {aviso}")

    st.subheader("Painel de Orçamento (Calculado pelo Servidor)")
    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Total estimado", formatar_brl(orc.total_brl), f"{orc.percentual_usado:.1f}% do orçamento")
    m2.metric("Seu orçamento", formatar_brl(orc.orcamento_brl))
    rotulo_dif = "Sobra" if orc.diferenca_brl >= 0 else "Acima do orçamento"
    m3.metric(rotulo_dif, formatar_brl(abs(orc.diferenca_brl)))
    m4.metric("Custo por pessoa/dia", formatar_brl(orc.por_pessoa_dia_brl))

    st.progress(min(int(orc.percentual_usado), 100), text=f"Uso do orçamento: {orc.percentual_usado:.1f}%")

    cat_cols = st.columns(4)
    for col, (chave, rotulo) in zip(cat_cols, ROTULOS_CATEGORIA.items()):
        valor = getattr(orc.por_categoria, chave)
        fatia = round((valor / orc.total_brl) * 100) if orc.total_brl > 0 else 0
        col.info(f"**{rotulo}**\n\n{formatar_brl(valor)} ({fatia}%)")

    st.subheader("Programação Dia a Dia")
    abas = st.tabs([f"Dia {d.numero}: {d.titulo}" for d in roteiro.dias])
    for aba, dia in zip(abas, roteiro.dias):
        with aba:
            subtotal = dia.hospedagem_brl + sum(a.custo_brl for a in dia.atividades)
            st.markdown(
                f"**Hospedagem da noite:** `{formatar_brl(dia.hospedagem_brl)}` · "
                f"**Total do dia:** `{formatar_brl(subtotal)}`"
            )
            for periodo in ("manha", "tarde", "noite"):
                atividades = [a for a in dia.atividades if a.periodo == periodo]
                if not atividades:
                    continue
                st.markdown(f"#### {ROTULOS_PERIODO[periodo]}")
                for a in atividades:
                    custo_txt = formatar_brl(a.custo_brl) if a.custo_brl > 0 else "Grátis"
                    if a.categoria in ("passeio", "refeicao"):
                        url_mapa = f"https://www.google.com/maps/search/?api=1&query={quote_plus(f'{a.nome} {roteiro.destino}')}"
                        st.markdown(f"- **{a.nome}** (`{a.categoria}` · **{custo_txt}** · [Ver no mapa]({url_mapa})): {a.descricao}")
                    else:
                        st.markdown(f"- **{a.nome}** (`{a.categoria}` · **{custo_txt}**): {a.descricao}")
            if dia.dica_do_dia:
                st.success(f"**Dica do dia:** {dia.dica_do_dia}")

    col_bag, col_dicas = st.columns(2)
    with col_bag:
        if dados_atuais.checklist_bagagem:
            st.subheader("Checklist de Bagagem (Gerado em Python)")
            for idx, item in enumerate(dados_atuais.checklist_bagagem):
                st.checkbox(item, key=f"bag_{idx}")
    with col_dicas:
        if roteiro.dicas_gerais:
            st.subheader("Dicas Gerais")
            for dica in roteiro.dicas_gerais:
                st.markdown(f"- {dica}")
else:
    st.markdown(
        """
        <div class="vazio-card">
          <span class="m-badge m-badge-pop">Seu Roteiro Sob Medida</span>
          <h3 style="margin: 0.5rem 0;">Pronto para planejar sua viagem?</h3>
          <p style="margin: 0; color: var(--v-muted);">
            Selecione um dos destinos populares acima para ver um resultado imediato ou preencha o formulário para gerar seu roteiro dia a dia com painel de orçamento.
          </p>
        </div>
        """,
        unsafe_allow_html=True,
    )

# ---------------------------------------------------------------------------
# Seção de Arquitetura
# ---------------------------------------------------------------------------
st.divider()
st.subheader("Como o Planejador Funciona por Dentro")
with st.expander("Por que a IA não faz as contas do orçamento?", expanded=True):
    st.write(
        "Modelos de linguagem (LLMs) preveem palavras e frequentemente erram somas aritméticas. "
        "Aqui o Google Gemini apenas estima o custo individual de cada atividade em JSON estruturado "
        "(**Pydantic v2**), e o módulo Python `app/orcamento.py` soma tudo no servidor com precisão determinística."
    )
with st.expander("Como funciona a verificação e autocorreção sem loop infinito?"):
    st.write(
        "Quando o JSON chega da IA, `app/verificacao.py` confere três regras em código: se o número de dias "
        "está exato, se o total não passou de **110% do orçamento** e se a quantidade de atividades respeita "
        "o ritmo escolhido. Se falhar, um único bloco `if` (nunca um laço `while`) reenvia o prompt **uma vez** apontando o erro exato."
    )
with st.expander("Como o site se protege contra Prompt Injection, XSS e abuso de cota?"):
    st.write(
        "Os textos livres têm caracteres `< >` removidos e são isolados dentro de tags `<pedido>...</pedido>` "
        "tratadas como dados; o frontend FastAPI usa `document.createElement` e `textContent` "
        "sob uma **Content-Security-Policy** restritiva; e o backend aplica idempotência, rate limit por IP e limite diário global."
    )

st.caption("Aviso: Os preços são estimativas geradas por IA e podem variar. Confira valores reais antes de reservar.")

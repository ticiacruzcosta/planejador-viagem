"""Interface em Streamlit para o Planejador de Viagem com IA.

Design e Layout:
- Estrutura Hero Split-Screen + Trusted By (inspirada no Wireframe Desktop/Mobile).
- Design System "Mindora" (Botões em pílula Dark Slate #1A2332 / Sage Green #5E8B7E /
  Dusty Pink #E8AEB7, Badges pastéis New/Popular/Premium, Cards arredondados 24px com
  sombra suave, Progress Card no painel de orçamento e Mood Cards para o ritmo).
- Todo o núcleo de engenharia (`app/`) é reaproveitado sem duplicar regras.
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path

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
    page_icon="✈️",
    layout="wide",
)

# Estilo CSS do Design System Mindora + Hero Split-Screen
st.markdown(
    """
    <style>
      .block-container { padding-top: 1.8rem; padding-bottom: 4rem; max-width: 1180px; }
      .mindora-hero {
        background: #FFFFFF;
        border: 1px solid #E2E8F0;
        border-radius: 28px;
        padding: 2.2rem 2.4rem;
        box-shadow: 0 8px 30px rgba(0, 0, 0, 0.06);
        margin-bottom: 1.5rem;
      }
      .mindora-badges { display: flex; flex-wrap: wrap; gap: 0.45rem; margin-bottom: 0.65rem; }
      .m-badge {
        display: inline-block;
        font-size: 0.76rem;
        font-weight: 700;
        padding: 0.24rem 0.78rem;
        border-radius: 999px;
      }
      .m-badge-new { background: rgba(232, 174, 183, 0.35); color: #9F1239; }
      .m-badge-pop { background: rgba(167, 199, 231, 0.38); color: #1E3A8A; }
      .m-badge-pre { background: rgba(243, 146, 0, 0.18); color: #B45309; }
      .m-badge-sage { background: rgba(94, 139, 126, 0.2); color: #2E7D6B; }
      .mindora-title {
        font-size: clamp(2rem, 3.8vw, 2.9rem);
        font-weight: 700;
        color: #1A2332;
        line-height: 1.15;
        margin: 0.3rem 0 0.75rem;
      }
      .mindora-title em {
        font-family: Georgia, "Times New Roman", serif;
        font-style: italic;
        color: #C2410C;
      }
      .mindora-sub {
        color: #5A6675;
        font-size: 1.02rem;
        line-height: 1.55;
        margin-bottom: 1.25rem;
      }
      .trusted-box {
        border-top: 1px solid #E2E8F0;
        padding-top: 1rem;
        margin-top: 1.1rem;
      }
      .trusted-caption { font-size: 0.76rem; color: #5A6675; margin-bottom: 0.45rem; display: block; }
      .trusted-pills { display: flex; flex-wrap: wrap; gap: 0.5rem; }
      .trusted-pill {
        background: #F4F6F9;
        border: 1px solid #E2E8F0;
        border-radius: 8px;
        padding: 0.25rem 0.7rem;
        font-size: 0.8rem;
        font-weight: 700;
        color: #2F3E46;
      }
      .mindora-card {
        background: #FFFFFF;
        border: 1px solid #E2E8F0;
        border-radius: 22px;
        padding: 1.35rem 1.5rem;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
        margin-bottom: 1rem;
      }
      div.stButton > button, div.stFormSubmitButton > button, div.stDownloadButton > button {
        border-radius: 999px !important;
        font-weight: 600 !important;
        padding: 0.55rem 1.25rem !important;
      }
    </style>
    """,
    unsafe_allow_html=True,
)

ROTULOS_PERIODO = {"manha": "🌅 Manhã", "tarde": "☀️ Tarde", "noite": "🌙 Noite"}
ROTULOS_CATEGORIA = {
    "hospedagem": "🏨 Hospedagem",
    "passeio": "🎟️ Passeios",
    "refeicao": "🍽️ Refeições",
    "transporte": "🚇 Transporte",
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


def _obter_config() -> Config:
    """Lê a configuração das variáveis de ambiente ou do `st.secrets` (Streamlit Cloud)."""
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
        "> ⚠️ Os preços são estimativas geradas por IA e podem variar. O orçamento não inclui passagens de ida e volta.",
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
            linhas.extend([f"> 💡 {dia.dica_do_dia}", ""])
    if dados.checklist_bagagem:
        linhas.extend(["## Checklist de bagagem", "", *[f"- [ ] {i}" for i in dados.checklist_bagagem], ""])
    if r.dicas_gerais:
        linhas.extend(["## Dicas gerais", "", *[f"- {d}" for d in r.dicas_gerais], ""])
    return "\n".join(linhas)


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
# HERO SPLIT-SCREEN (Wireframe 1 + Mindora Design System)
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
              <span class="trusted-pill">Pytest (77 testes)</span>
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
# Destinos Populares (Cards com imagem e botão de 1 clique)
# ---------------------------------------------------------------------------
st.markdown("### 🌍 Destinos Populares (Teste em 1 clique)")
col_p1, col_p2, col_p3 = st.columns(3)
with col_p1:
    img_lisboa = PASTA_STATIC / "destino-lisboa.svg"
    if img_lisboa.exists():
        st.image(str(img_lisboa), use_container_width=True)
    if st.button("▶ Lisboa, Portugal (3 dias · R$ 3.600)", use_container_width=True):
        p, r = obter_exemplo("lisboa")
        st.session_state.preset = p.model_dump()
        st.session_state.resultado = (p, r)
with col_p2:
    img_chapada = PASTA_STATIC / "destino-chapada.svg"
    if img_chapada.exists():
        st.image(str(img_chapada), use_container_width=True)
    if st.button("▶ Chapada Diamantina (3 dias · R$ 2.800)", use_container_width=True):
        p, r = obter_exemplo("chapada")
        st.session_state.preset = p.model_dump()
        st.session_state.resultado = (p, r)
with col_p3:
    img_gramado = PASTA_STATIC / "destino-gramado.svg"
    if img_gramado.exists():
        st.image(str(img_gramado), use_container_width=True)
    if st.button("▶ Gramado & Serra (3 dias · R$ 3.000)", use_container_width=True):
        p, r = obter_exemplo("gramado")
        st.session_state.preset = p.model_dump()
        st.session_state.resultado = (p, r)

# ---------------------------------------------------------------------------
# Formulário principal
# ---------------------------------------------------------------------------
st.markdown("### 🧭 Configure sua próxima viagem")
preset = st.session_state.preset
with st.form("form_roteiro"):
    c1, c2, c3, c4, c5 = st.columns([2.2, 1, 1, 1.4, 1.6])
    destino = c1.text_input("📍 Destino", value=preset["destino"], max_chars=80)
    dias = int(c2.number_input("📅 Dias (1–14)", min_value=1, max_value=14, value=int(preset["dias"]), step=1))
    viajantes = int(c3.number_input("👥 Viajantes (1–10)", min_value=1, max_value=10, value=int(preset["viajantes"]), step=1))
    orcamento_brl = float(
        c4.number_input("💳 Orçamento total (R$)", min_value=100.0, max_value=1_000_000.0, value=float(preset["orcamento_brl"]), step=100.0)
    )
    epoca = c5.text_input("☀️ Época da viagem", value=preset["epoca"], max_chars=40)

    c6, c7 = st.columns([1.8, 1.2])
    interesses = c6.multiselect("✨ Interesses (escolha pelo menos 1)", INTERESSES_OPCOES, default=preset["interesses"])
    ritmo = c7.radio(
        "🌿 Qual o ritmo da sua viagem?",
        options=["tranquilo", "moderado", "intenso"],
        format_func=lambda x: {"tranquilo": "🌿 Tranquilo (2–3/dia)", "moderado": "🧭 Moderado (3–4/dia)", "intenso": "⚡ Intenso (5–6/dia)"}[x],
        index=["tranquilo", "moderado", "intenso"].index(preset["ritmo"]),
        horizontal=True,
    )
    observacoes = st.text_area("📝 Observações (opcional, máx. 300 caracteres)", value=preset["observacoes"], max_chars=300)

    media_diaria = orcamento_brl / (dias * viajantes)
    st.caption(
        f"💡 Equivale a **{formatar_brl(media_diaria)} por pessoa/dia** · "
        "Cobre hospedagem, alimentação, passeios e transporte local (não inclui passagens de ida e volta)."
    )

    b1, b2 = st.columns([1.8, 1.2])
    enviar_ia = b1.form_submit_button("🚀 Gerar Roteiro com IA (Gemini)", type="primary", use_container_width=True)
    ver_exemplo = b2.form_submit_button("✨ Carregar Roteiro de Exemplo (Sem gastar API)", use_container_width=True)

if ver_exemplo:
    p, r = obter_exemplo(destino)
    st.session_state.resultado = (p, r)

if enviar_ia:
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
        st.error(f"Dados inválidos: Revise os campos preenchidos. ({erro.error_count()} erro(s))")
    else:
        cfg = _obter_config()
        if not cfg.gemini_api_key:
            st.warning(
                "A chave `GEMINI_API_KEY` não está configurada nos Secrets/variáveis de ambiente. "
                "Exibindo o roteiro de demonstração calculado pelo servidor para você testar a interface!"
            )
            st.session_state.resultado = obter_exemplo(pedido_validado.destino)
        else:
            permissao = _obter_limitador().tentar_consumir("streamlit-user")
            if not permissao.permitido:
                st.error("Limite de pedidos atingido. Aguarde alguns minutos ou use o botão de Roteiro de Exemplo.")
            else:
                with st.spinner("Consultando o Google Gemini e auditando o orçamento no servidor..."):
                    try:
                        cliente = ClienteGemini(cfg.gemini_api_key, cfg.gemini_model, cfg.timeout_ia_s)
                        resposta = asyncio.run(gerar_roteiro(pedido_validado, cliente))
                        st.session_state.resultado = (pedido_validado, resposta)
                    except ErroIA:
                        st.error("Não foi possível gerar o roteiro na IA agora. Tente novamente ou veja o roteiro de exemplo.")

# ---------------------------------------------------------------------------
# Exibição do resultado
# ---------------------------------------------------------------------------
if "resultado" in st.session_state:
    pedido_atual, dados_atuais = st.session_state.resultado
    roteiro = dados_atuais.roteiro
    orc = dados_atuais.orcamento

    st.divider()
    topo1, topo2 = st.columns([3, 1])
    with topo1:
        st.header(f"🗺️ Roteiro: {roteiro.destino}")
        st.write(
            f"**{pedido_atual.dias} dia(s)** · **{pedido_atual.viajantes} viajante(s)** · "
            f"ritmo **{pedido_atual.ritmo}** · **{pedido_atual.epoca}**"
        )
        st.write(roteiro.resumo)
    with topo2:
        st.download_button(
            "📥 Baixar em Markdown (.md)",
            data=_gerar_markdown(pedido_atual, dados_atuais),
            file_name="roteiro-viagem.md",
            mime="text/markdown",
            use_container_width=True,
        )

    if dados_atuais.avisos:
        for aviso in dados_atuais.avisos:
            st.warning(f"⚠️ Verificação do servidor: {aviso}")

    # Painel de orçamento (Progress Card style)
    st.subheader("💰 Painel de Orçamento (Calculado pelo Servidor)")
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

    # Roteiro dia a dia
    st.subheader("📅 Programação Dia a Dia")
    abas = st.tabs([f"Dia {d.numero}: {d.titulo}" for d in roteiro.dias])
    for aba, dia in zip(abas, roteiro.dias):
        with aba:
            subtotal = dia.hospedagem_brl + sum(a.custo_brl for a in dia.atividades)
            st.markdown(
                f"**🏨 Hospedagem da noite:** `{formatar_brl(dia.hospedagem_brl)}` · "
                f"**💳 Total do dia:** `{formatar_brl(subtotal)}`"
            )
            for periodo in ("manha", "tarde", "noite"):
                atividades = [a for a in dia.atividades if a.periodo == periodo]
                if not atividades:
                    continue
                st.markdown(f"#### {ROTULOS_PERIODO[periodo]}")
                for a in atividades:
                    custo_txt = formatar_brl(a.custo_brl) if a.custo_brl > 0 else "Grátis"
                    st.markdown(f"- **{a.nome}** (`{a.categoria}` · **{custo_txt}**): {a.descricao}")
            if dia.dica_do_dia:
                st.success(f"💡 **Dica do dia:** {dia.dica_do_dia}")

    col_bag, col_dicas = st.columns(2)
    with col_bag:
        if dados_atuais.checklist_bagagem:
            st.subheader("🧳 Checklist de Bagagem (Gerado em Python)")
            for idx, item in enumerate(dados_atuais.checklist_bagagem):
                st.checkbox(item, key=f"bag_{idx}")
    with col_dicas:
        if roteiro.dicas_gerais:
            st.subheader("📌 Dicas Gerais")
            for dica in roteiro.dicas_gerais:
                st.markdown(f"- {dica}")

# ---------------------------------------------------------------------------
# Seção de Arquitetura (Accordion / Expanders)
# ---------------------------------------------------------------------------
st.divider()
st.subheader("🛠️ Como o Planejador Funciona por Dentro")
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
        "tratadas como dados; o frontend FastAPI usa `document.createElement` e `textContent` (zero `innerHTML`) "
        "sob uma **Content-Security-Policy** restritiva; e o backend aplica rate limit por IP + limite diário global."
    )

st.caption("⚠️ Aviso fixo: Os preços são **estimativas** geradas por IA e podem variar. Confira valores reais antes de reservar.")

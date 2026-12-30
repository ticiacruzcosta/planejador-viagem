"""Contas do orçamento — feitas pelo CÓDIGO, nunca pela IA.

Modelos de linguagem erram aritmética com frequência. Por isso a IA só estima
o custo de cada item e o servidor soma tudo aqui, usando funções puras e
arredondamento exato de centavos com Decimal.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from decimal import Decimal, ROUND_HALF_UP

from app.schemas import Dia, Orcamento, PedidoRoteiro, PorCategoria, RoteiroIA

CATEGORIAS_PADRAO = ("hospedagem", "passeio", "refeicao", "transporte")
_CENTAVO = Decimal("0.01")
_DECIMO = Decimal("0.1")


def _para_decimal(valor: float | int | Decimal) -> Decimal:
    """Converte número para Decimal via string para evitar ruído binário de float."""
    if isinstance(valor, Decimal):
        return valor
    return Decimal(str(valor))


def arredondar_centavos(valor: float | int | Decimal) -> float:
    """Arredonda um valor monetário para 2 casas decimais (ROUND_HALF_UP)."""
    arredondado = _para_decimal(valor).quantize(_CENTAVO, rounding=ROUND_HALF_UP)
    resultado = float(arredondado)
    return 0.0 if resultado == 0.0 else resultado


def somar_por_categoria(dias: Sequence[Dia]) -> dict[str, float]:
    """Soma hospedagem e atividades por categoria de forma pura e determinística."""
    acumulado = {categoria: Decimal("0") for categoria in CATEGORIAS_PADRAO}

    for dia in dias:
        acumulado["hospedagem"] += _para_decimal(dia.hospedagem_brl)
        for atividade in dia.atividades:
            if atividade.categoria in acumulado:
                acumulado[atividade.categoria] += _para_decimal(atividade.custo_brl)

    return {categoria: arredondar_centavos(total) for categoria, total in acumulado.items()}


def calcular_media_pessoa_dia(total_brl: float | int | Decimal, viajantes: int, dias: int) -> float:
    """Calcula o gasto médio por pessoa por dia; retorna 0.0 se viajantes ou dias <= 0."""
    if viajantes <= 0 or dias <= 0:
        return 0.0
    divisor = Decimal(viajantes) * Decimal(dias)
    return arredondar_centavos(_para_decimal(total_brl) / divisor)


def calcular_percentual_usado(
    total_brl: float | int | Decimal, orcamento_brl: float | int | Decimal
) -> float:
    """Calcula o percentual do orçamento utilizado com 1 casa decimal; retorna 0.0 se teto <= 0."""
    teto = _para_decimal(orcamento_brl)
    if teto <= 0:
        return 0.0
    percentual = (_para_decimal(total_brl) / teto * Decimal("100")).quantize(
        _DECIMO, rounding=ROUND_HALF_UP
    )
    resultado = float(percentual)
    return 0.0 if resultado == 0.0 else resultado


def resumir_orcamento(
    categorias: Mapping[str, float | int | Decimal],
    orcamento_brl: float | int | Decimal,
    viajantes: int,
    dias: int,
) -> Orcamento:
    """Monta o resumo completo do orçamento a partir das somas por categoria."""
    categorias_dec = {
        categoria: _para_decimal(categorias.get(categoria, 0)).quantize(_CENTAVO, rounding=ROUND_HALF_UP)
        for categoria in CATEGORIAS_PADRAO
    }
    total_dec = sum(categorias_dec.values(), Decimal("0"))
    teto_dec = _para_decimal(orcamento_brl).quantize(_CENTAVO, rounding=ROUND_HALF_UP)
    diferenca_dec = teto_dec - total_dec

    return Orcamento(
        orcamento_brl=arredondar_centavos(teto_dec),
        total_brl=arredondar_centavos(total_dec),
        diferenca_brl=arredondar_centavos(diferenca_dec),
        percentual_usado=calcular_percentual_usado(total_dec, teto_dec),
        por_pessoa_dia_brl=calcular_media_pessoa_dia(total_dec, viajantes, dias),
        por_categoria=PorCategoria(**{k: arredondar_centavos(v) for k, v in categorias_dec.items()}),
        dentro_do_orcamento=total_dec <= teto_dec,
    )


def calcular_orcamento(roteiro: RoteiroIA, pedido: PedidoRoteiro) -> Orcamento:
    """Calcula o orçamento oficial de um roteiro usando os dias reais recebidos."""
    categorias = somar_por_categoria(roteiro.dias)
    # Usa os dias que REALMENTE vieram no roteiro (se faltarem dias, a conta continua honesta).
    dias_reais = len(roteiro.dias)
    return resumir_orcamento(
        categorias=categorias,
        orcamento_brl=pedido.orcamento_brl,
        viajantes=pedido.viajantes,
        dias=dias_reais,
    )

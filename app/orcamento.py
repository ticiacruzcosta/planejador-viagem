"""Contas do orçamento — feitas pelo CÓDIGO, nunca pela IA.

Modelos de linguagem erram aritmética com frequência. Por isso a IA só estima
o custo de cada item e o servidor soma tudo aqui, de forma determinística.
"""

from __future__ import annotations

from app.schemas import Orcamento, PedidoRoteiro, PorCategoria, RoteiroIA


def calcular_orcamento(roteiro: RoteiroIA, pedido: PedidoRoteiro) -> Orcamento:
    categorias = {"hospedagem": 0.0, "passeio": 0.0, "refeicao": 0.0, "transporte": 0.0}

    for dia in roteiro.dias:
        categorias["hospedagem"] += dia.hospedagem_brl
        for atividade in dia.atividades:
            categorias[atividade.categoria] += atividade.custo_brl

    total = sum(categorias.values())
    # Usa os dias que REALMENTE vieram no roteiro (se vierem errados, a conta continua honesta).
    dias_reais = len(roteiro.dias)
    pessoas_dia = pedido.viajantes * dias_reais
    por_pessoa_dia = total / pessoas_dia if pessoas_dia else 0.0

    return Orcamento(
        orcamento_brl=round(pedido.orcamento_brl, 2),
        total_brl=round(total, 2),
        diferenca_brl=round(pedido.orcamento_brl - total, 2),
        percentual_usado=round(total / pedido.orcamento_brl * 100, 1),
        por_pessoa_dia_brl=round(por_pessoa_dia, 2),
        por_categoria=PorCategoria(**{k: round(v, 2) for k, v in categorias.items()}),
        dentro_do_orcamento=total <= pedido.orcamento_brl,
    )

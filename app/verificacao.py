"""Verificação em código da resposta da IA.

Regras checadas:
- número de dias igual ao pedido;
- total estimado até 110% do orçamento (uma folga de 10%, já que são estimativas);
- quantidade de atividades por dia compatível com o ritmo escolhido.
Cada problema vira uma frase clara, usada tanto no prompt de correção quanto
nos avisos mostrados ao usuário.
"""

from __future__ import annotations

from app.orcamento import calcular_orcamento
from app.schemas import PedidoRoteiro, RoteiroIA

TOLERANCIA_ORCAMENTO = 1.10

# Limites (mínimo, máximo) de atividades por dia para cada ritmo.
LIMITES_RITMO: dict[str, tuple[int, int]] = {
    "tranquilo": (2, 3),
    "moderado": (3, 4),
    "intenso": (5, 6),
}


def formatar_brl(valor: float) -> str:
    """1234.5 -> 'R$ 1.234,50' (formato brasileiro, sem depender do locale do servidor)."""
    texto = f"{valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {texto}"


def verificar_roteiro(roteiro: RoteiroIA, pedido: PedidoRoteiro) -> list[str]:
    problemas: list[str] = []

    recebidos = len(roteiro.dias)
    if recebidos != pedido.dias:
        problemas.append(
            f"O roteiro tem {recebidos} dia(s), mas foram pedidos exatamente {pedido.dias}."
        )

    total = calcular_orcamento(roteiro, pedido).total_brl
    limite = pedido.orcamento_brl * TOLERANCIA_ORCAMENTO
    if total > limite:
        problemas.append(
            f"O custo total estimado ({formatar_brl(total)}) passa de 110% do orçamento "
            f"de {formatar_brl(pedido.orcamento_brl)} (limite de {formatar_brl(limite)})."
        )

    minimo, maximo = LIMITES_RITMO[pedido.ritmo]
    dias_fora_do_ritmo = [
        f"dia {dia.numero} ({len(dia.atividades)})"
        for dia in roteiro.dias
        if not (minimo <= len(dia.atividades) <= maximo)
    ]
    if dias_fora_do_ritmo:
        problemas.append(
            f"O ritmo '{pedido.ritmo}' pede de {minimo} a {maximo} atividades por dia, "
            f"mas veio fora dessa faixa no {', '.join(dias_fora_do_ritmo)}."
        )

    return problemas

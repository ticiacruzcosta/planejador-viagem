"""Checklist de bagagem gerado em código Python (determinístico, zero custo de tokens).

Excelente exemplo para entrevista da divisão "O que a IA faz vs. O que o código faz":
como já sabemos os interesses e a época informados no formulário, não precisamos
gastar tokens do modelo para montar um checklist básico de preparação.
"""

from __future__ import annotations

from app.schemas import PedidoRoteiro

ITENS_BASE = [
    "Documento de identidade ou passaporte válido e cartões habilitados",
    "Carregador de celular, bateria portátil (powerbank) e adaptador de tomada",
    "Medicamentos de uso contínuo e kit básico de primeiros socorros",
]

ITENS_POR_INTERESSE: dict[str, list[str]] = {
    "cultura": ["Calçado confortável para caminhar em museus e centros históricos"],
    "historia": ["Garrafa de água reutilizável para passeios longos a pé"],
    "gastronomia": ["Lista de pratos típicos locais e reserva antecipada para jantares concorridos"],
    "natureza": ["Repelente de insetos, protetor solar e mochila de ataque leve"],
    "praia": ["Roupa de banho, óculos de sol com proteção UV, chapéu e canga"],
    "aventura": ["Tênis ou bota de trilha amaciada e capa de chuva impermeável"],
    "compras": ["Espaço extra na mala ou sacola dobrável para compras"],
    "vida noturna": ["Documento com foto para entrada em bares e casas noturnas"],
    "arte": ["Caderno de anotações ou espaço livre no celular para fotos"],
    "familia": ["Lanches rápidos, agasalho extra e entretenimento para deslocamentos"],
}

PALAVRAS_FRIO = ("inverno", "junho", "julho", "agosto", "outono", "serra", "frio")
PALAVRAS_CALOR = ("verão", "verao", "dezembro", "janeiro", "fevereiro", "carnaval", "calor")


def gerar_checklist_bagagem(pedido: PedidoRoteiro) -> list[str]:
    """Gera uma lista sem itens repetidos baseada nos interesses e na época."""
    itens: list[str] = list(ITENS_BASE)

    for interesse in pedido.interesses:
        for sugestao in ITENS_POR_INTERESSE.get(interesse, []):
            if sugestao not in itens:
                itens.append(sugestao)

    epoca_lower = pedido.epoca.lower()
    if any(p in epoca_lower for p in PALAVRAS_FRIO):
        itens.append("Casaco corta-vento e roupas em camadas para variações de temperatura")
    elif any(p in epoca_lower for p in PALAVRAS_CALOR):
        itens.append("Roupas leves e respiráveis, boné e hidratação reforçada")

    return itens

"""Testes automáticos das funções puras e do cálculo de orçamento do servidor."""

import json

import pytest

from app.bagagem import gerar_checklist_bagagem
from app.orcamento import (
    arredondar_centavos,
    calcular_media_pessoa_dia,
    calcular_orcamento,
    calcular_percentual_usado,
    resumir_orcamento,
    somar_por_categoria,
)
from app.planejador import interpretar_roteiro
from app.schemas import Atividade, Dia, PedidoRoteiro
from app.verificacao import formatar_brl, verificar_roteiro
from tests.conftest import pedido_valido, roteiro_json


def _dia_exemplo(numero: int, hospedagem: float, atividades: list[tuple[str, float]]) -> Dia:
    """Cria um Dia válido para testar as funções puras de orçamento."""
    periodos = ("manha", "tarde", "noite")
    return Dia(
        numero=numero,
        titulo=f"Dia {numero}",
        hospedagem_brl=hospedagem,
        atividades=[
            Atividade(
                periodo=periodos[i % 3],
                nome=f"Item {i + 1}",
                descricao="Descrição de teste",
                categoria=categoria,
                custo_brl=custo,
            )
            for i, (categoria, custo) in enumerate(atividades)
        ],
        dica_do_dia="Dica de teste",
    )


# ---------------------------------------------------------------------------
# 1. Soma por categoria
# ---------------------------------------------------------------------------
def test_somar_por_categoria_agrupa_todos_os_dias_e_categorias():
    dias = [
        _dia_exemplo(
            1,
            hospedagem=350.0,
            atividades=[("passeio", 120.0), ("refeicao", 85.5), ("transporte", 30.0)],
        ),
        _dia_exemplo(
            2,
            hospedagem=400.0,
            atividades=[("passeio", 80.0), ("refeicao", 94.5), ("refeicao", 40.0)],
        ),
    ]

    soma = somar_por_categoria(dias)

    assert soma == {
        "hospedagem": 750.0,
        "passeio": 200.0,
        "refeicao": 220.0,
        "transporte": 30.0,
    }


def test_somar_por_categoria_sem_transporte_mantem_categoria_zerada():
    dias = [_dia_exemplo(1, hospedagem=250.0, atividades=[("passeio", 60.0)])]
    assert somar_por_categoria(dias) == {
        "hospedagem": 250.0,
        "passeio": 60.0,
        "refeicao": 0.0,
        "transporte": 0.0,
    }


def test_soma_total_e_por_categoria():
    # 2 dias x (hospedagem 200 + passeio 100 + refeição 100 + transporte 100) = 1000
    pedido = PedidoRoteiro(**pedido_valido(dias=2, viajantes=2, orcamento_brl=2000))
    orc = calcular_orcamento(interpretar_roteiro(roteiro_json(dias=2)), pedido)

    assert orc.total_brl == 1000.0
    assert orc.por_categoria.hospedagem == 400.0
    assert orc.por_categoria.passeio == 200.0
    assert orc.por_categoria.refeicao == 200.0
    assert orc.por_categoria.transporte == 200.0
    assert orc.por_pessoa_dia_brl == 250.0      # 1000 / (2 pessoas x 2 dias)
    assert orc.diferenca_brl == 1000.0
    assert orc.percentual_usado == 50.0
    assert orc.dentro_do_orcamento is True


def test_ignora_qualquer_total_inventado_pela_ia():
    dados = json.loads(roteiro_json(dias=1))
    dados["total_brl"] = 1.0  # campo que não existe no schema: é descartado
    pedido = PedidoRoteiro(**pedido_valido(dias=1, viajantes=1))
    orc = calcular_orcamento(interpretar_roteiro(json.dumps(dados)), pedido)
    assert orc.total_brl == 500.0


# ---------------------------------------------------------------------------
# 2. Média por pessoa por dia
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("total", "viajantes", "dias", "esperado"),
    [
        (1000.0, 2, 2, 250.0),
        (100.0, 3, 1, 33.33),
        (200.0, 3, 1, 66.67),
        (1500.5, 2, 5, 150.05),
        (0.0, 2, 3, 0.0),
    ],
)
def test_calcular_media_pessoa_dia(total, viajantes, dias, esperado):
    assert calcular_media_pessoa_dia(total, viajantes, dias) == esperado


# ---------------------------------------------------------------------------
# 3. Orçamento por zero viajante ou zero dias (sem divisão por zero)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("viajantes", "dias"),
    [
        (0, 3),
        (2, 0),
        (0, 0),
        (-1, 2),
        (2, -3),
    ],
)
def test_media_por_zero_viajante_ou_zero_dias_devolve_zero(viajantes, dias):
    assert calcular_media_pessoa_dia(1200.0, viajantes, dias) == 0.0


def test_resumir_orcamento_com_zero_viajantes_ou_zero_dias_nao_quebra():
    categorias = {"hospedagem": 400.0, "passeio": 100.0, "refeicao": 100.0, "transporte": 50.0}

    orc_sem_viajantes = resumir_orcamento(categorias, orcamento_brl=1000.0, viajantes=0, dias=2)
    assert orc_sem_viajantes.total_brl == 650.0
    assert orc_sem_viajantes.por_pessoa_dia_brl == 0.0

    orc_sem_dias = resumir_orcamento(categorias, orcamento_brl=1000.0, viajantes=2, dias=0)
    assert orc_sem_dias.total_brl == 650.0
    assert orc_sem_dias.por_pessoa_dia_brl == 0.0


def test_somar_por_categoria_com_zero_dias_devolve_tudo_zerado():
    assert somar_por_categoria([]) == {
        "hospedagem": 0.0,
        "passeio": 0.0,
        "refeicao": 0.0,
        "transporte": 0.0,
    }


def test_percentual_usado_com_orcamento_zero_devolve_zero():
    assert calcular_percentual_usado(500.0, 0.0) == 0.0
    assert calcular_percentual_usado(500.0, -100.0) == 0.0


# ---------------------------------------------------------------------------
# 4. Arredondamento de centavos
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("entrada", "esperado"),
    [
        (0.1 + 0.2, 0.3),
        (1.005, 1.01),   # ROUND_HALF_UP: meio centavo sobe
        (2.675, 2.68),   # evita o round() bancário que daria 2.67
        (10.994, 10.99),
        (10.995, 11.0),
        (-0.0, 0.0),
    ],
)
def test_arredondar_centavos_precisao_financeira(entrada, esperado):
    assert arredondar_centavos(entrada) == esperado


def test_centavos_somam_sem_erro_de_arredondamento():
    pedido = PedidoRoteiro(**pedido_valido(dias=1, viajantes=3, orcamento_brl=1000))
    roteiro = interpretar_roteiro(roteiro_json(dias=1, custo=0.1, hospedagem=0.2))
    orc = calcular_orcamento(roteiro, pedido)

    assert orc.total_brl == 0.5
    assert orc.por_categoria.hospedagem == 0.2
    assert orc.por_categoria.passeio == 0.1
    assert orc.por_pessoa_dia_brl == 0.17  # 0.50 / 3 = 0.1666... -> 0.17


def test_soma_varios_centavos_em_categorias_sem_ruido_de_float():
    dias = [
        _dia_exemplo(
            1,
            hospedagem=199.99,
            atividades=[("passeio", 0.1), ("refeicao", 33.33), ("transporte", 4.75)],
        ),
        _dia_exemplo(
            2,
            hospedagem=199.99,
            atividades=[("passeio", 0.2), ("refeicao", 33.33), ("refeicao", 33.34)],
        ),
    ]
    soma = somar_por_categoria(dias)
    assert soma == {
        "hospedagem": 399.98,
        "passeio": 0.3,
        "refeicao": 100.0,
        "transporte": 4.75,
    }
    orc = resumir_orcamento(soma, orcamento_brl=505.03, viajantes=2, dias=2)
    assert orc.total_brl == 505.03
    assert orc.diferenca_brl == 0.0
    assert orc.dentro_do_orcamento is True


# ---------------------------------------------------------------------------
# 5. Orçamento estourado
# ---------------------------------------------------------------------------
def test_acima_do_orcamento_fica_negativo():
    pedido = PedidoRoteiro(**pedido_valido(dias=2, orcamento_brl=800))
    orc = calcular_orcamento(interpretar_roteiro(roteiro_json(dias=2)), pedido)

    assert orc.total_brl == 1000.0
    assert orc.diferenca_brl == -200.0
    assert orc.percentual_usado == 125.0
    assert orc.dentro_do_orcamento is False


def test_orcamento_estourado_por_um_centavo_marca_fora_do_orcamento():
    categorias = {"hospedagem": 500.0, "passeio": 250.0, "refeicao": 200.0, "transporte": 50.01}
    orc = resumir_orcamento(categorias, orcamento_brl=1000.0, viajantes=2, dias=2)

    assert orc.total_brl == 1000.01
    assert orc.diferenca_brl == -0.01
    assert orc.percentual_usado == 100.0
    assert orc.dentro_do_orcamento is False


def test_orcamento_no_limite_exato_esta_dentro_do_orcamento():
    categorias = {"hospedagem": 500.0, "passeio": 250.0, "refeicao": 200.0, "transporte": 50.0}
    orc = resumir_orcamento(categorias, orcamento_brl=1000.0, viajantes=2, dias=2)

    assert orc.total_brl == 1000.0
    assert orc.diferenca_brl == 0.0
    assert orc.percentual_usado == 100.0
    assert orc.dentro_do_orcamento is True


# ---------------------------------------------------------------------------
# 6. Dias faltando
# ---------------------------------------------------------------------------
def test_dias_faltando_usa_dias_reais_na_media_e_dispara_aviso_na_verificacao():
    # Pedido pede 5 dias, mas a IA devolve apenas 2 dias (faltam 3 dias)
    pedido = PedidoRoteiro(**pedido_valido(dias=5, viajantes=2, orcamento_brl=3000))
    roteiro_incompleto = interpretar_roteiro(roteiro_json(dias=2))  # total = 1000

    orc = calcular_orcamento(roteiro_incompleto, pedido)
    # 1000 / (2 viajantes x 2 dias REAIS) = 250.0 (não 1000 / (2 x 5) = 100.0)
    assert orc.total_brl == 1000.0
    assert orc.por_pessoa_dia_brl == 250.0

    problemas = verificar_roteiro(roteiro_incompleto, pedido)
    assert any("2 dia(s)" in p and "5" in p for p in problemas)


# ---------------------------------------------------------------------------
# Formatação e bagagem (testes existentes preservados)
# ---------------------------------------------------------------------------
def test_formatacao_em_reais():
    assert formatar_brl(1234.5) == "R$ 1.234,50"
    assert formatar_brl(0) == "R$ 0,00"


def test_checklist_bagagem_adapta_aos_interesses_e_epoca():
    pedido_frio = PedidoRoteiro(**pedido_valido(interesses=["aventura", "natureza"], epoca="julho (inverno)"))
    itens_frio = gerar_checklist_bagagem(pedido_frio)
    assert any("trilha" in i for i in itens_frio)
    assert any("corta-vento" in i for i in itens_frio)

    pedido_calor = PedidoRoteiro(**pedido_valido(interesses=["praia"], epoca="janeiro (verão)"))
    itens_calor = gerar_checklist_bagagem(pedido_calor)
    assert any("banho" in i for i in itens_calor)
    assert any("respiráveis" in i for i in itens_calor)

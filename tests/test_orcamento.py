"""As contas do orçamento são feitas pelo servidor."""

import json

from app.bagagem import gerar_checklist_bagagem
from app.orcamento import calcular_orcamento
from app.planejador import interpretar_roteiro
from app.schemas import PedidoRoteiro
from app.verificacao import formatar_brl
from tests.conftest import pedido_valido, roteiro_json


def test_soma_total_e_por_categoria():
    # 2 dias x (hospedagem 200 + passeio 100 + refeição 100 + transporte 100) = 1000
    pedido = PedidoRoteiro(**pedido_valido(dias=2, viajantes=2, orcamento_brl=2000))
    orc = calcular_orcamento(interpretar_roteiro(roteiro_json(dias=2)), pedido)

    assert orc.total_brl == 1000
    assert orc.por_categoria.hospedagem == 400
    assert orc.por_categoria.passeio == 200
    assert orc.por_categoria.refeicao == 200
    assert orc.por_categoria.transporte == 200
    assert orc.por_pessoa_dia_brl == 250      # 1000 / (2 pessoas x 2 dias)
    assert orc.diferenca_brl == 1000
    assert orc.percentual_usado == 50.0
    assert orc.dentro_do_orcamento is True


def test_ignora_qualquer_total_inventado_pela_ia():
    dados = json.loads(roteiro_json(dias=1))
    dados["total_brl"] = 1.0  # campo que não existe no schema: é descartado
    pedido = PedidoRoteiro(**pedido_valido(dias=1, viajantes=1))
    orc = calcular_orcamento(interpretar_roteiro(json.dumps(dados)), pedido)
    assert orc.total_brl == 500


def test_centavos_somam_sem_erro_de_arredondamento():
    pedido = PedidoRoteiro(**pedido_valido(dias=1, viajantes=3, orcamento_brl=1000))
    roteiro = interpretar_roteiro(roteiro_json(dias=1, custo=0.1, hospedagem=0.2))
    assert calcular_orcamento(roteiro, pedido).total_brl == 0.5


def test_acima_do_orcamento_fica_negativo():
    pedido = PedidoRoteiro(**pedido_valido(dias=2, orcamento_brl=800))
    orc = calcular_orcamento(interpretar_roteiro(roteiro_json(dias=2)), pedido)
    assert orc.diferenca_brl == -200
    assert orc.dentro_do_orcamento is False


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


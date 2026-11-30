"""Verificação em código e a regra de UMA correção, no máximo."""

import asyncio

import pytest

from app.cliente_ia import ErroIA
from app.planejador import gerar_roteiro, interpretar_roteiro
from app.schemas import PedidoRoteiro
from app.verificacao import verificar_roteiro
from tests.conftest import ClienteFalso, pedido_valido, roteiro_json

# Pedido padrão dos testes: 2 dias, orçamento R$ 2.000 (limite de 110% = R$ 2.200).
# roteiro_json(dias=2) custa R$ 1.000; com custo=400 e hospedagem=1000 custa R$ 4.400.
CARO = dict(custo=400, hospedagem=1000)


def gerar(pedido, falso):
    return asyncio.run(gerar_roteiro(pedido, falso))


@pytest.fixture
def pedido():
    return PedidoRoteiro(**pedido_valido(dias=2, orcamento_brl=2000))


def test_roteiro_correto_nao_tem_problemas(pedido):
    assert verificar_roteiro(interpretar_roteiro(roteiro_json(dias=2)), pedido) == []


def test_detecta_dias_errados(pedido):
    problemas = verificar_roteiro(interpretar_roteiro(roteiro_json(dias=3)), pedido)
    assert problemas == ["O roteiro tem 3 dia(s), mas foram pedidos exatamente 2."]


def test_detecta_estouro_de_orcamento(pedido):
    problemas = verificar_roteiro(interpretar_roteiro(roteiro_json(dias=2, **CARO)), pedido)
    assert len(problemas) == 1
    assert "R$ 4.400,00" in problemas[0] and "R$ 2.200,00" in problemas[0]


def test_ate_110_por_cento_e_aceito():
    # Total de R$ 1.000 com orçamento de R$ 910: 109,9% -> sem problema.
    pedido = PedidoRoteiro(**pedido_valido(dias=2, orcamento_brl=910))
    assert verificar_roteiro(interpretar_roteiro(roteiro_json(dias=2)), pedido) == []


def test_sem_problemas_chama_a_ia_uma_vez(pedido):
    falso = ClienteFalso(roteiro_json(dias=2))
    resposta = gerar(pedido, falso)
    assert len(falso.chamadas) == 1
    assert resposta.avisos == [] and resposta.corrigido is False


def test_correcao_bem_sucedida(pedido):
    falso = ClienteFalso(roteiro_json(dias=3), roteiro_json(dias=2))
    resposta = gerar(pedido, falso)
    assert len(falso.chamadas) == 2
    assert resposta.corrigido is True
    assert resposta.avisos == []
    assert len(resposta.roteiro.dias) == 2


def test_prompt_de_correcao_diz_exatamente_o_erro(pedido):
    falso = ClienteFalso(roteiro_json(dias=3), roteiro_json(dias=2))
    gerar(pedido, falso)
    segunda = falso.chamadas[1]
    # Histórico: pedido original, resposta anterior da IA e a mensagem de correção.
    assert [papel for papel, _ in segunda] == ["user", "model", "user"]
    assert "O roteiro tem 3 dia(s), mas foram pedidos exatamente 2." in segunda[2][1]


def test_problema_persistente_vira_aviso_sem_loop(pedido):
    # A IA erra sempre. O ClienteFalso tem 5 respostas, mas só 2 podem ser usadas.
    falso = ClienteFalso(*[roteiro_json(dias=2, **CARO)] * 5)
    resposta = gerar(pedido, falso)
    assert len(falso.chamadas) == 2           # 1 original + 1 correção, nunca mais
    assert len(falso.respostas) == 3           # sobraram respostas: não houve loop
    assert resposta.corrigido is True
    assert len(resposta.avisos) == 1 and "110%" in resposta.avisos[0]
    assert resposta.orcamento.total_brl == 4400


def test_dois_problemas_ao_mesmo_tempo(pedido):
    falso = ClienteFalso(roteiro_json(dias=4, **CARO), roteiro_json(dias=4, **CARO))
    resposta = gerar(pedido, falso)
    assert len(falso.chamadas) == 2
    assert len(resposta.avisos) == 2


def test_falha_na_correcao_mantem_primeiro_roteiro(pedido):
    falso = ClienteFalso(roteiro_json(dias=3), ErroIA("caiu"))
    resposta = gerar(pedido, falso)
    assert len(falso.chamadas) == 2
    assert len(resposta.roteiro.dias) == 3
    assert resposta.corrigido is False
    assert "Não foi possível corrigir o roteiro automaticamente." in resposta.avisos


def test_correcao_com_json_invalido_mantem_primeiro_roteiro(pedido):
    falso = ClienteFalso(roteiro_json(dias=3), "isso não é json")
    resposta = gerar(pedido, falso)
    assert len(falso.chamadas) == 2 and len(resposta.roteiro.dias) == 3


def test_erro_na_primeira_chamada_sobe_como_erro_ia(pedido):
    with pytest.raises(ErroIA):
        gerar(pedido, ClienteFalso(ErroIA("cota estourada")))


def test_detecta_ritmo_fora_da_faixa():
    # roteiro_json tem 3 atividades por dia -> é válido para "moderado" (3–4),
    # mas inválido para "intenso" (5–6).
    pedido_intenso = PedidoRoteiro(**pedido_valido(dias=2, ritmo="intenso"))
    problemas = verificar_roteiro(interpretar_roteiro(roteiro_json(dias=2)), pedido_intenso)
    assert len(problemas) == 1
    assert "ritmo 'intenso'" in problemas[0]
    assert "dia 1 (3)" in problemas[0]


def test_registra_tentativas_e_tempo_de_execucao(pedido):
    direto = gerar(pedido, ClienteFalso(roteiro_json(dias=2)))
    assert direto.tentativas == 1
    assert direto.tempo_s >= 0

    com_correcao = gerar(pedido, ClienteFalso(roteiro_json(dias=3), roteiro_json(dias=2)))
    assert com_correcao.tentativas == 2
    assert com_correcao.tempo_s >= 0


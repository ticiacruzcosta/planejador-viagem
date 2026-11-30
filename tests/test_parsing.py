"""Interpretação (parsing) da resposta da IA."""

import json

import pytest

from app.planejador import ErroRespostaInvalida, extrair_json, interpretar_roteiro
from tests.conftest import roteiro_json


def test_json_puro():
    roteiro = interpretar_roteiro(roteiro_json(dias=3))
    assert len(roteiro.dias) == 3
    assert roteiro.dias[0].atividades[0].categoria == "passeio"


def test_json_dentro_de_cercas_markdown():
    texto = f"Aqui está:\n```json\n{roteiro_json()}\n```\nBoa viagem!"
    assert len(interpretar_roteiro(texto).dias) == 2


def test_cerca_sem_linguagem():
    assert extrair_json('```\n{"a": 1}\n```') == {"a": 1}


def test_json_com_texto_em_volta_sem_cerca():
    assert extrair_json('Claro! {"a": 1} Espero ter ajudado.') == {"a": 1}


@pytest.mark.parametrize("texto", ["", "não é json", "[1, 2, 3]", '{"a": '])
def test_json_invalido_gera_erro(texto):
    with pytest.raises(ErroRespostaInvalida):
        extrair_json(texto)


def test_json_fora_do_schema_gera_erro():
    with pytest.raises(ErroRespostaInvalida):
        interpretar_roteiro('{"destino": "X"}')


def test_categoria_desconhecida_gera_erro():
    dados = json.loads(roteiro_json())
    dados["dias"][0]["atividades"][0]["categoria"] = "cassino"
    with pytest.raises(ErroRespostaInvalida):
        interpretar_roteiro(json.dumps(dados))


def test_custos_negativos_viram_zero():
    dados = json.loads(roteiro_json())
    dados["dias"][0]["atividades"][0]["custo_brl"] = -50
    dados["dias"][0]["hospedagem_brl"] = -300
    roteiro = interpretar_roteiro(json.dumps(dados))
    assert roteiro.dias[0].atividades[0].custo_brl == 0
    assert roteiro.dias[0].hospedagem_brl == 0


def test_dia_sem_atividades_gera_erro():
    dados = json.loads(roteiro_json())
    dados["dias"][0]["atividades"] = []
    with pytest.raises(ErroRespostaInvalida):
        interpretar_roteiro(json.dumps(dados))

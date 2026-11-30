"""Peças compartilhadas pelos testes. Nenhum teste chama a API real do Gemini."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.cliente_ia import ErroIA
from app.config import Config
from app.main import criar_app
from app.schemas import PedidoRoteiro

CHAVE_FALSA = "CHAVE-SECRETA-DE-TESTE-123"


class ClienteFalso:
    """Imita o ClienteGemini: devolve respostas programadas, em ordem, e conta as chamadas.

    Cada item de `respostas` pode ser um texto (resposta da IA) ou uma exceção (erro da API).
    """

    def __init__(self, *respostas: str | Exception) -> None:
        self.respostas = list(respostas)
        self.chamadas: list[list[tuple[str, str]]] = []

    async def gerar(self, sistema: str, mensagens: list[tuple[str, str]]) -> str:
        self.chamadas.append(list(mensagens))
        if not self.respostas:
            raise AssertionError("ClienteFalso chamado mais vezes do que o esperado")
        resposta = self.respostas.pop(0)
        if isinstance(resposta, Exception):
            raise resposta
        return resposta


def roteiro_json(dias: int = 2, custo: float = 100.0, hospedagem: float = 200.0) -> str:
    """Gera um roteiro válido em JSON. Por dia: 1 passeio, 1 refeição e 1 transporte de `custo`."""
    return json.dumps(
        {
            "destino": "Lisboa",
            "resumo": "Roteiro de teste.",
            "dias": [
                {
                    "numero": n,
                    "titulo": f"Dia {n}",
                    "hospedagem_brl": hospedagem,
                    "atividades": [
                        {"periodo": "manha", "nome": "Museu", "descricao": "Visita.", "categoria": "passeio", "custo_brl": custo},
                        {"periodo": "tarde", "nome": "Almoço", "descricao": "Tasca típica.", "categoria": "refeicao", "custo_brl": custo},
                        {"periodo": "noite", "nome": "Metrô", "descricao": "Volta ao hotel.", "categoria": "transporte", "custo_brl": custo},
                    ],
                    "dica_do_dia": "Leve água.",
                }
                for n in range(1, dias + 1)
            ],
            "dicas_gerais": ["Use transporte público."],
        },
        ensure_ascii=False,
    )


def pedido_valido(**mudancas) -> dict:
    dados = {
        "destino": "Lisboa",
        "dias": 2,
        "viajantes": 2,
        "orcamento_brl": 2000,
        "epoca": "maio",
        "interesses": ["cultura", "gastronomia"],
        "ritmo": "moderado",
        "observacoes": "",
    }
    dados.update(mudancas)
    return dados


@pytest.fixture
def pedido() -> PedidoRoteiro:
    return PedidoRoteiro(**pedido_valido())


def config_teste(**mudancas) -> Config:
    valores = dict(
        gemini_api_key=CHAVE_FALSA,
        gemini_model="modelo-falso",
        rate_limit_max=5,
        rate_limit_janela_s=600,
        limite_diario=150,
        timeout_ia_s=5,
    )
    valores.update(mudancas)
    return Config(**valores)


def criar_cliente_http(falso: ClienteFalso | None = None, **config) -> TestClient:
    """TestClient com config de teste e cliente de IA falso."""
    return TestClient(criar_app(config_teste(**config), cliente=falso))


__all__ = ["ClienteFalso", "ErroIA", "roteiro_json", "pedido_valido", "criar_cliente_http", "config_teste", "CHAVE_FALSA"]

"""Testes da API HTTP: códigos de status, rate limit e erros sem vazamento."""

import logging

from app.cliente_ia import ErroIA
from app.rate_limit import LimitadorDeTaxa
from tests.conftest import ClienteFalso, criar_cliente_http, pedido_valido, roteiro_json


def test_pedido_valido_devolve_roteiro_e_orcamento():
    http = criar_cliente_http(ClienteFalso(roteiro_json(dias=2)))
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 200
    corpo = resposta.json()
    assert len(corpo["roteiro"]["dias"]) == 2
    assert corpo["orcamento"]["total_brl"] == 1000
    assert corpo["avisos"] == []


def test_erro_da_api_vira_502_sem_vazar_detalhes(caplog):
    detalhe = "403 PERMISSION_DENIED chave AIza-segredo invalida em https://interno"
    http = criar_cliente_http(ClienteFalso(ErroIA(detalhe)))
    with caplog.at_level(logging.ERROR):
        resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 502
    assert resposta.json() == {"detail": "Não foi possível gerar o roteiro agora. Tente novamente em instantes."}
    assert "PERMISSION_DENIED" not in resposta.text
    assert "PERMISSION_DENIED" in caplog.text   # o detalhe vai só para o log


def test_resposta_invalida_da_ia_vira_502():
    # A IA erra duas vezes seguidas (1ª tentativa + 1 repetição): só então vira 502.
    http = criar_cliente_http(ClienteFalso("desculpe, não consigo", ""))
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 502
    assert "JSON" not in resposta.text


def test_json_quebrado_da_ia_e_repetido_uma_vez_e_se_recupera():
    falso = ClienteFalso("{ quebrado", roteiro_json(dias=2))
    http = criar_cliente_http(falso)
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 200
    assert len(falso.chamadas) == 2


def test_sem_chave_devolve_503():
    http = criar_cliente_http(None, gemini_api_key="")
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 503


def test_rota_exemplo_funciona_mesmo_sem_chave_configurada():
    http = criar_cliente_http(None, gemini_api_key="")
    for busca, esperado in [
        ("lisboa", "Lisboa, Portugal"),
        ("Chapada Diamantina, BA", "Chapada Diamantina, BA"),
        ("Gramado e Canela, RS", "Gramado e Canela, RS"),
    ]:
        resposta = http.get("/api/exemplo", params={"destino": busca})
        assert resposta.status_code == 200
        corpo = resposta.json()
        assert corpo["pedido"]["destino"] == esperado
        assert len(corpo["dados"]["roteiro"]["dias"]) == 3
        assert corpo["dados"]["orcamento"]["total_brl"] > 0
        assert corpo["dados"]["avisos"] == []
        assert len(corpo["dados"]["checklist_bagagem"]) >= 4




def test_rate_limit_por_ip_devolve_429():
    falso = ClienteFalso(*[roteiro_json(dias=2)] * 10)
    http = criar_cliente_http(falso, rate_limit_max=2)
    assert http.post("/api/roteiro", json=pedido_valido()).status_code == 200
    assert http.post("/api/roteiro", json=pedido_valido()).status_code == 200
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 429
    assert "muitos pedidos" in resposta.json()["detail"]
    assert int(resposta.headers["Retry-After"]) > 0
    assert len(falso.chamadas) == 2  # o pedido bloqueado não chegou à IA


def test_limite_diario_global_devolve_429():
    http = criar_cliente_http(ClienteFalso(*[roteiro_json(dias=2)] * 10), limite_diario=1)
    assert http.post("/api/roteiro", json=pedido_valido()).status_code == 200
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 429
    assert "limite de roteiros de hoje" in resposta.json()["detail"]


def test_pedidos_invalidos_nao_consomem_o_limite():
    http = criar_cliente_http(ClienteFalso(roteiro_json(dias=2)), rate_limit_max=1)
    for _ in range(5):
        assert http.post("/api/roteiro", json=pedido_valido(dias=99)).status_code == 422
    assert http.post("/api/roteiro", json=pedido_valido()).status_code == 200


def test_corpo_grande_demais_devolve_413():
    http = criar_cliente_http(ClienteFalso())
    resposta = http.post(
        "/api/roteiro", content=b"x" * 20_000, headers={"content-type": "application/json"}
    )
    assert resposta.status_code == 413


def test_idempotency_key_evita_cobrar_duas_vezes_o_mesmo_pedido():
    falso = ClienteFalso(roteiro_json(dias=2))
    http = criar_cliente_http(falso, rate_limit_max=1)
    cabecalhos = {"Idempotency-Key": "idem-teste-duplo-clique-01"}

    r1 = http.post("/api/roteiro", json=pedido_valido(), headers=cabecalhos)
    r2 = http.post("/api/roteiro", json=pedido_valido(), headers=cabecalhos)

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.json() == r2.json()
    assert len(falso.chamadas) == 1  # segunda chamada reaproveitou o cache sem chamar a IA


def test_campo_desconhecido_no_422_nao_ecoa_chave_interna():
    http = criar_cliente_http(ClienteFalso())
    resposta = http.post("/api/roteiro", json=pedido_valido(chave_secreta_invasor=123))
    assert resposta.status_code == 422
    assert "chave_secreta_invasor" not in resposta.text
    assert resposta.json()["erros"] == [{"campo": "formulario", "mensagem": "campo não permitido"}]


# ---- Limitador isolado, com relógio falso (sem esperar 10 minutos de verdade) ----
class Relogio:
    def __init__(self):
        self.agora = 1000.0

    def __call__(self):
        return self.agora


def test_janela_libera_novamente_depois_do_tempo():
    relogio = Relogio()
    limitador = LimitadorDeTaxa(max_por_ip=2, janela_s=600, max_diario=100, relogio=relogio)
    assert limitador.tentar_consumir("1.1.1.1").permitido
    assert limitador.tentar_consumir("1.1.1.1").permitido
    bloqueado = limitador.tentar_consumir("1.1.1.1")
    assert not bloqueado.permitido and bloqueado.motivo == "ip"
    assert limitador.tentar_consumir("2.2.2.2").permitido   # outro IP não é afetado
    relogio.agora += 601
    assert limitador.tentar_consumir("1.1.1.1").permitido


def test_bloqueio_por_ip_nao_gasta_o_limite_diario():
    limitador = LimitadorDeTaxa(max_por_ip=1, janela_s=600, max_diario=2, relogio=Relogio())
    assert limitador.tentar_consumir("a").permitido
    for _ in range(5):
        assert not limitador.tentar_consumir("a").permitido
    assert limitador.tentar_consumir("b").permitido


def test_corpo_chunked_sem_content_length_grande_devolve_413():
    def fluxo_grande():
        for _ in range(20):
            yield b"x" * 1024  # 20 KB sem Content-Length (Transfer-Encoding: chunked)

    http = criar_cliente_http(ClienteFalso())
    resposta = http.post(
        "/api/roteiro",
        content=fluxo_grande(),
        headers={"content-type": "application/json"},
    )
    assert resposta.status_code == 413
    assert resposta.headers["x-content-type-options"] == "nosniff"


def test_flood_de_requisicoes_invalidas_bate_no_limite_de_rajada():
    http = criar_cliente_http(ClienteFalso(), rate_limit_rajada_min=3)
    for _ in range(3):
        assert http.post("/api/roteiro", json=pedido_valido(dias=99)).status_code == 422
    bloqueado = http.post("/api/roteiro", json=pedido_valido(dias=99))
    assert bloqueado.status_code == 429
    assert int(bloqueado.headers["Retry-After"]) > 0


def test_timeout_global_da_ia_devolve_504():
    import asyncio

    class ClienteLento:
        async def gerar(self, sistema, mensagens):
            await asyncio.sleep(2)
            return roteiro_json(dias=2)

    http = criar_cliente_http(ClienteLento(), timeout_ia_s=0.05)
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 504
    assert "demorou mais" in resposta.json()["detail"]


def test_limite_de_concorrencia_devolve_503_com_retry_after():
    http = criar_cliente_http(ClienteFalso(roteiro_json(dias=2)), max_concorrencia_ia=1)
    http.app.state.chamadas_ia_ativas = 1  # simula 1 chamada já ocupando o slot
    resposta = http.post("/api/roteiro", json=pedido_valido())
    assert resposta.status_code == 503
    assert resposta.headers["Retry-After"] == "10"
    assert "ao mesmo tempo" in resposta.json()["detail"]

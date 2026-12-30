"""Orquestração: prompt -> IA -> parse -> verificação -> no máximo UMA correção.

A correção é um único `if`, sem laço. Isso garante, por construção, que o
servidor nunca faz mais de 2 chamadas à IA por pedido.
"""

from __future__ import annotations

import json
import logging
import re
import time

from pydantic import ValidationError

from app.bagagem import gerar_checklist_bagagem
from app.cliente_ia import ClienteIA, ErroIA, Mensagem
from app.orcamento import calcular_orcamento
from app.prompts import PROMPT_SISTEMA, montar_prompt_correcao, montar_prompt_usuario
from app.schemas import PedidoRoteiro, RespostaRoteiro, RoteiroIA
from app.verificacao import verificar_roteiro

logger = logging.getLogger(__name__)

# Captura o conteúdo de ```json ... ``` (ou só ``` ... ```), caso o modelo use cercas.
_CERCA = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)


class ErroRespostaInvalida(ErroIA):
    """A IA respondeu, mas o conteúdo não é um roteiro válido."""


def extrair_json(texto: str) -> dict:
    """Extrai o objeto JSON da resposta, tolerando cercas de markdown e texto em volta."""
    conteudo = texto.strip()
    cerca = _CERCA.search(conteudo)
    if cerca:
        conteudo = cerca.group(1)
    else:
        inicio, fim = conteudo.find("{"), conteudo.rfind("}")
        if inicio != -1 and fim > inicio:
            conteudo = conteudo[inicio : fim + 1]
    try:
        dados = json.loads(conteudo)
    except json.JSONDecodeError as erro:
        raise ErroRespostaInvalida(f"JSON inválido na resposta da IA: {erro}") from erro
    if not isinstance(dados, dict):
        raise ErroRespostaInvalida("A resposta da IA não é um objeto JSON.")
    return dados


def interpretar_roteiro(texto: str) -> RoteiroIA:
    """Texto da IA -> RoteiroIA validado pelo Pydantic (custos negativos já viram 0)."""
    try:
        return RoteiroIA.model_validate(extrair_json(texto))
    except ValidationError as erro:
        raise ErroRespostaInvalida(f"Resposta fora do schema: {erro}") from erro


async def gerar_roteiro(pedido: PedidoRoteiro, cliente: ClienteIA) -> RespostaRoteiro:
    inicio = time.perf_counter()
    mensagens: list[Mensagem] = [("user", montar_prompt_usuario(pedido))]

    # 1ª tentativa. Se falhar aqui, o erro sobe e vira 502.
    texto = await cliente.gerar(PROMPT_SISTEMA, mensagens)
    tentativas = 1
    try:
        roteiro = interpretar_roteiro(texto)
    except ErroRespostaInvalida:
        # Caso de borda: a IA devolveu JSON quebrado/vazio ou fora do schema.
        # Em vez de falhar de cara, repetimos o pedido UMA vez (se falhar de novo, sobe o erro).
        logger.warning("Resposta da IA inválida; repetindo o pedido uma vez.")
        tentativas = 2
        texto = await cliente.gerar(PROMPT_SISTEMA, mensagens)
        roteiro = interpretar_roteiro(texto)
    problemas = verificar_roteiro(roteiro, pedido)
    corrigido = False
    avisos: list[str] = []

    # Correção: no máximo UMA vez (if, não while).
    if problemas:
        tentativas += 1
        logger.info("Roteiro com problemas, pedindo correção: %s", problemas)
        mensagens_correcao: list[Mensagem] = [
            *mensagens,
            ("model", texto),  # mostramos à IA a própria resposta anterior
            ("user", montar_prompt_correcao(problemas)),
        ]
        try:
            texto_corrigido = await cliente.gerar(PROMPT_SISTEMA, mensagens_correcao)
            roteiro = interpretar_roteiro(texto_corrigido)
            corrigido = True
            problemas = verificar_roteiro(roteiro, pedido)
        except ErroIA:
            # Se a correção falhar, ficamos com o primeiro roteiro em vez de devolver erro.
            logger.exception("Falha na tentativa de correção; mantendo o primeiro roteiro.")
            avisos.append("Não foi possível corrigir o roteiro automaticamente.")

    # O que ainda estiver errado vira aviso para o usuário.
    avisos = problemas + avisos
    duracao_s = round(time.perf_counter() - inicio, 2)

    logger.info(
        # Privacidade: não registramos o destino nem textos digitados pelo usuário.
        "roteiro_concluido dias=%d tentativas=%d corrigido=%s avisos=%d tempo_s=%.2f",
        pedido.dias,
        tentativas,
        corrigido,
        len(avisos),
        duracao_s,
    )

    return RespostaRoteiro(
        roteiro=roteiro,
        orcamento=calcular_orcamento(roteiro, pedido),
        avisos=avisos,
        corrigido=corrigido,
        tentativas=tentativas,
        tempo_s=duracao_s,
        checklist_bagagem=gerar_checklist_bagagem(pedido),
    )

"""Cliente de IA.

`ClienteIA` é uma interface (Protocol): qualquer objeto com o método `gerar`
serve. Em produção usamos `ClienteGemini`; nos testes, um cliente falso que
devolve respostas prontas — assim os testes não gastam a cota da API.
"""

from __future__ import annotations

import logging
from typing import Literal, Protocol

from app.schemas import RoteiroIA

logger = logging.getLogger(__name__)

Papel = Literal["user", "model"]
Mensagem = tuple[Papel, str]  # ("user", "texto") ou ("model", "resposta anterior")


class ErroIA(Exception):
    """Qualquer falha ao obter ou interpretar a resposta da IA (vira HTTP 502)."""


class ClienteIA(Protocol):
    async def gerar(self, sistema: str, mensagens: list[Mensagem]) -> str: ...


class ClienteGemini:
    """Implementação real usando o SDK oficial `google-genai`."""

    def __init__(
        self,
        api_key: str,
        modelo: str,
        timeout_s: int = 90,
        max_output_tokens: int = 4096,
    ) -> None:
        # Import aqui dentro: os testes nem precisam carregar o SDK.
        from google import genai
        from google.genai import types

        self._types = types
        self._modelo = modelo
        self._max_output_tokens = max_output_tokens
        self._cliente = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=timeout_s * 1000),  # em milissegundos
        )

    async def gerar(self, sistema: str, mensagens: list[Mensagem]) -> str:
        types = self._types
        conteudos = [
            types.Content(role=papel, parts=[types.Part(text=texto)])
            for papel, texto in mensagens
        ]
        config = types.GenerateContentConfig(
            system_instruction=sistema,
            response_mime_type="application/json",
            response_schema=RoteiroIA,  # saída estruturada a partir do modelo Pydantic
            temperature=0.7,
            max_output_tokens=self._max_output_tokens,
        )
        try:
            resposta = await self._cliente.aio.models.generate_content(
                model=self._modelo, contents=conteudos, config=config
            )
        except Exception as erro:  # rede, cota, chave inválida, modelo inexistente...
            # O detalhe técnico fica no log; quem chamou só recebe ErroIA.
            raise ErroIA(f"Falha na chamada ao Gemini: {type(erro).__name__}: {erro}") from erro

        texto = getattr(resposta, "text", None)
        if not texto:
            raise ErroIA("O Gemini devolveu uma resposta vazia (possível bloqueio de segurança).")
        return texto

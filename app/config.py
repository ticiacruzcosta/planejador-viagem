"""Configuração lida das variáveis de ambiente.

Tudo que muda entre "minha máquina" e "produção" (chave, modelo, limites)
fica aqui, e NADA disso é escrito no código-fonte.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

# Padrão verificado em https://ai.google.dev/gemini-api/docs/models (nov/2026):
# modelo com selo "Stable". Pode ser trocado só pela variável GEMINI_MODEL.
MODELO_PADRAO = "gemini-3.5-flash-lite"


def _int_env(nome: str, padrao: int) -> int:
    """Lê um inteiro positivo do ambiente; se vier vazio ou inválido, usa o padrão."""
    valor = os.getenv(nome, "").strip()
    try:
        numero = int(valor)
    except ValueError:
        return padrao
    return numero if numero > 0 else padrao


@dataclass(frozen=True)
class Config:
    gemini_api_key: str
    gemini_model: str
    rate_limit_max: int        # pedidos por IP dentro da janela
    rate_limit_janela_s: int   # tamanho da janela, em segundos
    limite_diario: int         # pedidos totais (todos os IPs) em 24 h
    timeout_ia_s: int          # tempo máximo total esperando a IA por pedido
    max_output_tokens: int = 4096    # teto de tokens gerados pela IA por chamada
    max_concorrencia_ia: int = 5     # chamadas simultâneas máximas à IA
    rate_limit_rajada_min: int = 60  # teto bruto de POST /api/roteiro por IP/min (inclui 422)

    @classmethod
    def do_ambiente(cls) -> "Config":
        return cls(
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_model=os.getenv("GEMINI_MODEL", "").strip() or MODELO_PADRAO,
            rate_limit_max=_int_env("RATE_LIMIT_MAX", 5),
            rate_limit_janela_s=_int_env("RATE_LIMIT_WINDOW", 600),
            limite_diario=_int_env("DAILY_LIMIT", 150),
            timeout_ia_s=_int_env("GEMINI_TIMEOUT", 90),
            max_output_tokens=min(_int_env("GEMINI_MAX_OUTPUT_TOKENS", 4096), 8192),
            max_concorrencia_ia=_int_env("MAX_CONCURRENT_IA", 5),
            rate_limit_rajada_min=_int_env("RATE_LIMIT_BURST_PER_MIN", 60),
        )

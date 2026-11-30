"""Limpeza de textos livres digitados pelo usuário.

Objetivo: o texto que vai para dentro de <pedido>...</pedido> no prompt
não pode "fechar" a tag nem carregar caracteres estranhos.
"""

from __future__ import annotations

import re
import unicodedata

# Caracteres de controle (exceto espaço comum), inclusive \n e \t,
# que viram espaço para o texto ficar numa linha só.
_ESPACOS = re.compile(r"\s+")
# < e > são removidos: assim ninguém escreve "</pedido>" para escapar da tag.
_PROIBIDOS = re.compile(r"[<>{}`\\]")


def limpar_texto(valor: str) -> str:
    """Normaliza, remove caracteres de controle/proibidos e junta espaços."""
    texto = unicodedata.normalize("NFKC", valor)
    # Categoria "C*" = caracteres de controle/formatação invisíveis (ex.: \x00, zero-width).
    texto = "".join(
        " " if unicodedata.category(c).startswith("C") else c for c in texto
    )
    texto = _PROIBIDOS.sub("", texto)
    return _ESPACOS.sub(" ", texto).strip()

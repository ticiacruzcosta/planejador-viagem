"""Modelos Pydantic: o "contrato" dos dados.

Há três grupos:
1. PedidoRoteiro  -> o que o navegador envia (validação rígida, gera 422).
2. RoteiroIA      -> o formato que exigimos do Gemini (Roteiro > Dia > Atividade).
3. RespostaRoteiro-> o que devolvemos ao navegador (roteiro + contas do servidor + avisos).
"""

from __future__ import annotations

import math
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.limpeza import limpar_texto

Periodo = Literal["manha", "tarde", "noite"]
Categoria = Literal["passeio", "refeicao", "transporte"]
Ritmo = Literal["tranquilo", "moderado", "intenso"]
Interesse = Literal[
    "cultura",
    "historia",
    "gastronomia",
    "natureza",
    "praia",
    "aventura",
    "compras",
    "vida noturna",
    "arte",
    "familia",
]

# strict=True: "3" (texto), True (booleano) ou 3.5 não passam como número inteiro.
InteiroEstrito = Annotated[int, Field(strict=True)]
# strict=True em float aceita int e float reais, mas recusa texto ("5000") e booleano (True).
NumeroEstrito = Annotated[float, Field(strict=True)]


# ---------------------------------------------------------------------------
# 1. Entrada
# ---------------------------------------------------------------------------
class PedidoRoteiro(BaseModel):
    # extra="forbid": campos desconhecidos no JSON geram 422.
    model_config = ConfigDict(extra="forbid")

    destino: str = Field(min_length=2, max_length=80)
    dias: InteiroEstrito = Field(ge=1, le=14)
    viajantes: InteiroEstrito = Field(ge=1, le=10)
    orcamento_brl: NumeroEstrito = Field(ge=100, le=1_000_000, allow_inf_nan=False)
    epoca: str = Field(min_length=2, max_length=40)
    interesses: list[Interesse] = Field(min_length=1, max_length=10)
    ritmo: Ritmo
    observacoes: str = Field(default="", max_length=300)

    # mode="before": limpamos ANTES de checar o tamanho, então um texto feito só
    # de espaços/caracteres proibidos vira "" e é recusado pelo min_length.
    @field_validator("destino", "epoca", "observacoes", mode="before")
    @classmethod
    def limpar_textos(cls, valor: object) -> object:
        return limpar_texto(valor) if isinstance(valor, str) else valor

    @field_validator("interesses")
    @classmethod
    def remover_repetidos(cls, valor: list[str]) -> list[str]:
        return list(dict.fromkeys(valor))  # remove duplicados mantendo a ordem


# ---------------------------------------------------------------------------
# 2. Formato exigido da IA (vira o response_schema do Gemini)
# ---------------------------------------------------------------------------
def _custo_seguro(valor: object) -> object:
    """Custo negativo (ou NaN/infinito) vira 0. Tipos errados seguem para o Pydantic recusar."""
    if isinstance(valor, bool):
        return valor
    if isinstance(valor, (int, float)):
        if not math.isfinite(valor) or valor < 0:
            return 0.0
    return valor


class Atividade(BaseModel):
    periodo: Periodo = Field(description="manha, tarde ou noite")
    nome: str = Field(description="Nome curto da atividade")
    descricao: str = Field(description="Uma ou duas frases sobre a atividade")
    categoria: Categoria = Field(description="passeio, refeicao ou transporte")
    custo_brl: float = Field(description="Custo estimado TOTAL para o grupo, em reais")

    @field_validator("custo_brl", mode="before")
    @classmethod
    def zerar_custo_negativo(cls, valor: object) -> object:
        return _custo_seguro(valor)


class Dia(BaseModel):
    numero: int = Field(description="Número do dia, começando em 1")
    titulo: str = Field(description="Tema ou região do dia")
    hospedagem_brl: float = Field(description="Custo estimado TOTAL da hospedagem do grupo nesta noite, em reais")
    atividades: list[Atividade] = Field(min_length=1)
    dica_do_dia: str

    @field_validator("hospedagem_brl", mode="before")
    @classmethod
    def zerar_hospedagem_negativa(cls, valor: object) -> object:
        return _custo_seguro(valor)


class RoteiroIA(BaseModel):
    destino: str
    resumo: str = Field(description="Resumo do roteiro em até 3 frases")
    dias: list[Dia] = Field(min_length=1)
    dicas_gerais: list[str]


# ---------------------------------------------------------------------------
# 3. Saída para o navegador
# ---------------------------------------------------------------------------
class PorCategoria(BaseModel):
    hospedagem: float
    passeio: float
    refeicao: float
    transporte: float


class Orcamento(BaseModel):
    orcamento_brl: float
    total_brl: float
    diferenca_brl: float          # positivo = sobrou; negativo = passou
    percentual_usado: float
    por_pessoa_dia_brl: float
    por_categoria: PorCategoria
    dentro_do_orcamento: bool


class RespostaRoteiro(BaseModel):
    roteiro: RoteiroIA
    orcamento: Orcamento
    avisos: list[str]
    corrigido: bool               # True se foi preciso pedir uma correção à IA
    tentativas: int = 1           # 1 (de primeira) ou 2 (com autocorreção)
    tempo_s: float = 0.0          # tempo total gasto gerando e validando, em segundos
    checklist_bagagem: list[str] = Field(default_factory=list)


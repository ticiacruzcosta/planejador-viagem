"""Aplicação FastAPI: rotas da API + arquivos do site (static/).

Ordem das checagens em POST /api/roteiro (importa!):
1. Pydantic valida o corpo  -> 422 (não consome o rate limit)
2. Chave configurada?        -> 503 (não consome o rate limit)
3. Rate limit IP + diário    -> 429
4. Chama a IA                -> 502 se falhar (detalhe só no log)
"""

from __future__ import annotations

import logging
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.cliente_ia import ClienteGemini, ClienteIA, ErroIA
from app.config import Config
from app.exemplo import obter_exemplo
from app.planejador import gerar_roteiro
from app.rate_limit import LimitadorDeTaxa
from app.schemas import PedidoRoteiro, RespostaRoteiro
from app.seguranca import SegurancaMiddleware

logger = logging.getLogger("planejador")
PASTA_STATIC = Path(__file__).resolve().parent.parent / "static"

MSG_429_IP = "Você fez muitos pedidos em pouco tempo. Aguarde alguns minutos e tente de novo."
MSG_429_DIARIO = "O site atingiu o limite de roteiros de hoje. Volte amanhã!"
MSG_502 = "Não foi possível gerar o roteiro agora. Tente novamente em instantes."
MSG_503 = "O serviço de IA não está configurado no servidor."

# Tradução das mensagens de validação mais comuns do Pydantic (que vêm em inglês).
_MENSAGENS_422 = {
    "missing": "campo obrigatório",
    "greater_than_equal": "deve ser no mínimo {ge}",
    "less_than_equal": "deve ser no máximo {le}",
    "string_too_short": "texto curto demais (mínimo {min_length} caracteres)",
    "string_too_long": "texto longo demais (máximo {max_length} caracteres)",
    "too_short": "selecione pelo menos {min_length} opção",
    "too_long": "selecione no máximo {max_length} opções",
    "literal_error": "valor não permitido",
    "int_type": "deve ser um número inteiro",
    "float_type": "deve ser um número",
    "finite_number": "deve ser um número válido",
    "extra_forbidden": "campo não permitido",
}


def _traduzir_erros(erros: list[dict]) -> list[dict]:
    """Converte os erros do Pydantic em {campo, mensagem} — sem ecoar o valor enviado."""
    saida = []
    for erro in erros:
        loc = [str(p) for p in erro.get("loc", []) if p != "body"]
        modelo = _MENSAGENS_422.get(erro.get("type", ""), "valor inválido")
        try:
            mensagem = modelo.format(**(erro.get("ctx") or {}))
        except (KeyError, IndexError):
            mensagem = "valor inválido"
        saida.append({"campo": loc[0] if loc else "corpo", "mensagem": mensagem})
    return saida


def criar_app(config: Config | None = None, cliente: ClienteIA | None = None) -> FastAPI:
    """Fábrica da aplicação. Os testes passam uma Config e um cliente falso."""
    config = config or Config.do_ambiente()

    # Site público: sem /docs nem /openapi.json (menos superfície de ataque, e o
    # Swagger usaria scripts externos, bloqueados pela nossa CSP).
    app = FastAPI(title="Planejador de Viagem com IA", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(SegurancaMiddleware)

    app.state.config = config
    app.state.limitador = LimitadorDeTaxa(
        config.rate_limit_max, config.rate_limit_janela_s, config.limite_diario
    )
    # Cliente real só é criado se houver chave. Sem chave -> 503.
    if cliente is None and config.gemini_api_key:
        cliente = ClienteGemini(config.gemini_api_key, config.gemini_model, config.timeout_ia_s)
    app.state.cliente = cliente

    @app.exception_handler(RequestValidationError)
    async def erro_validacao(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={"detail": "Dados inválidos. Revise os campos.", "erros": _traduzir_erros(exc.errors())},
        )

    @app.get("/api/saude")
    async def saude() -> dict:
        return {"status": "ok"}

    @app.get("/api/exemplo")
    async def roteiro_exemplo(destino: str = "lisboa") -> dict:
        """Devolve um roteiro de demonstração calculado pelo servidor, sem gastar a API."""
        pedido, resposta = obter_exemplo(destino)
        return {"pedido": pedido.model_dump(), "dados": resposta.model_dump()}

    @app.post("/api/roteiro", response_model=RespostaRoteiro)
    async def criar_roteiro(pedido: PedidoRoteiro, request: Request):
        # Se chegou aqui, o Pydantic já validou o pedido (inválido = 422 antes desta linha).
        cliente_ia: ClienteIA | None = request.app.state.cliente
        if cliente_ia is None:
            raise HTTPException(status_code=503, detail=MSG_503)

        # Atrás do proxy do Render, o uvicorn roda com --proxy-headers para este ser o IP real.
        ip = request.client.host if request.client else "desconhecido"
        resultado = request.app.state.limitador.tentar_consumir(ip)
        if not resultado.permitido:
            return JSONResponse(
                status_code=429,
                content={"detail": MSG_429_DIARIO if resultado.motivo == "diario" else MSG_429_IP},
                headers={"Retry-After": str(resultado.tentar_em_s)},
            )

        try:
            return await gerar_roteiro(pedido, cliente_ia)
        except ErroIA:
            logger.exception("Erro ao gerar roteiro com a IA")  # detalhe técnico só no log
            raise HTTPException(status_code=502, detail=MSG_502)

    # Por último: o site estático em "/" (index.html, style.css, app.js).
    app.mount("/", StaticFiles(directory=PASTA_STATIC, html=True), name="static")
    return app


load_dotenv()  # lê o .env em desenvolvimento; em produção as variáveis vêm do Render
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
app = criar_app()

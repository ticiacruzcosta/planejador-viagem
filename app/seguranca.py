"""Cabeçalhos de segurança aplicados a TODAS as respostas."""

from __future__ import annotations

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

# CSP restritiva: só carrega scripts, estilos, imagens e conexões do próprio site.
# Sem 'unsafe-inline': scripts/estilos embutidos no HTML são bloqueados pelo navegador.
CSP = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self'",
        "connect-src 'self'",
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ]
)

CABECALHOS_SEGURANCA = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

TAMANHO_MAXIMO_CORPO = 16 * 1024  # 16 KB: o formulário real tem bem menos que isso


class SegurancaMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        # Recusa corpos enormes antes de o servidor ler tudo para a memória.
        tamanho = request.headers.get("content-length")
        if tamanho and tamanho.isdigit() and int(tamanho) > TAMANHO_MAXIMO_CORPO:
            resposta: Response = JSONResponse(
                {"detail": "Pedido grande demais."}, status_code=413
            )
        else:
            resposta = await call_next(request)
        for nome, valor in CABECALHOS_SEGURANCA.items():
            resposta.headers[nome] = valor
        return resposta

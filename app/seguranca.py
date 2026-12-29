"""Cabeçalhos de segurança, limite real de corpo (inclusive chunked) e anti-flood bruto."""

from __future__ import annotations

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.rate_limit import LimitadorDeTaxa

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


class SegurancaMiddleware:
    """Middleware ASGI puro:
    - Aplica cabeçalhos de segurança em TODAS as respostas.
    - Bloqueia corpos maiores que 16 KB tanto via Content-Length quanto via streaming/chunked.
    - Aplica limite bruto de rajada em POST /api/roteiro (antes do Pydantic) para barrar floods de 422.
    """

    def __init__(self, app: ASGIApp, max_rajada_min: int = 60) -> None:
        self.app = app
        self._limitador_rajada = LimitadorDeTaxa(
            max_por_ip=max_rajada_min,
            janela_s=60,
            max_diario=max(max_rajada_min * 1000, 10_000),
        )

    @staticmethod
    def _anexar_cabecalhos(message: Message) -> None:
        if message["type"] != "http.response.start":
            return
        headers = list(message.get("headers", []))
        existentes = {k.lower() for k, _ in headers}
        for nome, valor in CABECALHOS_SEGURANCA.items():
            chave = nome.lower().encode("latin-1")
            if chave not in existentes:
                headers.append((chave, valor.encode("latin-1")))
        message["headers"] = headers

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_com_seguranca(message: Message) -> None:
            self._anexar_cabecalhos(message)
            await send(message)

        # 1. Anti-flood bruto em POST /api/roteiro (barra milhares de 422 antes de gastar CPU)
        if scope.get("method") == "POST" and scope.get("path") == "/api/roteiro":
            cliente = scope.get("client")
            ip = cliente[0] if cliente else "desconhecido"
            resultado = self._limitador_rajada.tentar_consumir(ip)
            if not resultado.permitido:
                resposta = JSONResponse(
                    {"detail": "Muitas requisições em sequência. Aguarde um minuto e tente novamente."},
                    status_code=429,
                    headers={"Retry-After": str(resultado.tentar_em_s)},
                )
                await resposta(scope, receive, send_com_seguranca)
                return

        # 2. Checagem rápida pelo cabeçalho Content-Length
        cabecalhos = dict((k.lower(), v) for k, v in scope.get("headers", []))
        tamanho_raw = cabecalhos.get(b"content-length", b"").decode("latin-1", errors="ignore").strip()
        if tamanho_raw.isdigit() and int(tamanho_raw) > TAMANHO_MAXIMO_CORPO:
            resposta = JSONResponse({"detail": "Pedido grande demais."}, status_code=413)
            await resposta(scope, receive, send_com_seguranca)
            return

        # 3. Leitura limitada em streaming (barra bypass via Transfer-Encoding: chunked)
        if scope.get("method") in ("POST", "PUT", "PATCH"):
            pedacos: list[bytes] = []
            bytes_lidos = 0
            while True:
                mensagem = await receive()
                if mensagem["type"] != "http.request":
                    break
                corpo = mensagem.get("body", b"")
                bytes_lidos += len(corpo)
                if bytes_lidos > TAMANHO_MAXIMO_CORPO:
                    resposta = JSONResponse({"detail": "Pedido grande demais."}, status_code=413)
                    await resposta(scope, receive, send_com_seguranca)
                    return
                if corpo:
                    pedacos.append(corpo)
                if not mensagem.get("more_body", False):
                    break

            corpo_completo = b"".join(pedacos)
            entregue = False

            async def receive_com_buffer() -> Message:
                nonlocal entregue
                if not entregue:
                    entregue = True
                    return {"type": "http.request", "body": corpo_completo, "more_body": False}
                return {"type": "http.disconnect"}

            await self.app(scope, receive_com_buffer, send_com_seguranca)
            return

        await self.app(scope, receive, send_com_seguranca)

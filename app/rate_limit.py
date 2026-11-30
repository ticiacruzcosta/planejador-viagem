"""Rate limit em memória: por IP (janela deslizante) + limite diário global.

Por que os dois?
- Por IP: impede que UMA pessoa faça centenas de pedidos.
- Diário global: mesmo com muitos IPs diferentes, a cota da API tem um teto.

Limitação conhecida: fica na memória do processo, então zera quando o servidor
reinicia e não é compartilhado entre várias instâncias (seria preciso Redis).
"""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable, Literal

UM_DIA_S = 24 * 60 * 60


@dataclass(frozen=True)
class Resultado:
    permitido: bool
    motivo: Literal["ip", "diario"] | None = None
    tentar_em_s: int = 0  # usado no cabeçalho Retry-After


class LimitadorDeTaxa:
    def __init__(
        self,
        max_por_ip: int,
        janela_s: int,
        max_diario: int,
        relogio: Callable[[], float] = time.monotonic,
    ) -> None:
        self.max_por_ip = max_por_ip
        self.janela_s = janela_s
        self.max_diario = max_diario
        self._relogio = relogio  # injetável para os testes "avançarem o tempo"
        self._por_ip: dict[str, deque[float]] = {}
        self._global: deque[float] = deque()
        self._trava = threading.Lock()

    @staticmethod
    def _descartar_antigos(fila: deque[float], limite: float) -> None:
        while fila and fila[0] <= limite:
            fila.popleft()

    def _faxina(self, agora: float) -> None:
        """Remove IPs sem pedidos recentes, para a memória não crescer sem fim."""
        for ip in [ip for ip, fila in self._por_ip.items() if not fila or fila[-1] <= agora - self.janela_s]:
            del self._por_ip[ip]

    def tentar_consumir(self, ip: str) -> Resultado:
        """Verifica os dois limites e só registra o pedido se AMBOS permitirem."""
        with self._trava:
            agora = self._relogio()
            if len(self._por_ip) > 10_000:
                self._faxina(agora)

            self._descartar_antigos(self._global, agora - UM_DIA_S)
            if len(self._global) >= self.max_diario:
                espera = self._global[0] + UM_DIA_S - agora
                return Resultado(False, "diario", max(1, math.ceil(espera)))

            fila = self._por_ip.setdefault(ip, deque())
            self._descartar_antigos(fila, agora - self.janela_s)
            if len(fila) >= self.max_por_ip:
                espera = fila[0] + self.janela_s - agora
                return Resultado(False, "ip", max(1, math.ceil(espera)))

            fila.append(agora)
            self._global.append(agora)
            return Resultado(True)

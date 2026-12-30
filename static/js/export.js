/* Exportação do roteiro em Markdown e download local. */

import { brl, el, mostrarToast, ROTULO_SELO, ROTULOS_CATEGORIA, ROTULOS_PERIODO } from "./dom.js";
import { calcularOrcamentoAtivo, estado, obterListaCompletaBagagem, subtotalDoDia } from "./state.js";

export function gerarMarkdown({ pedido, dados }) {
  const { roteiro, avisos = [], checklist_bagagem: bagagem = [] } = dados;
  const orc = calcularOrcamentoAtivo(pedido, roteiro);
  const linhas = [
    `# Roteiro: ${roteiro.destino}`,
    "",
    `- **Dias:** ${pedido.dias} · **Viajantes:** ${pedido.viajantes} · **Ritmo:** ${pedido.ritmo} · **Época:** ${pedido.epoca}`,
    `- **Interesses:** ${pedido.interesses.join(", ")}`,
    "",
    roteiro.resumo,
    "",
    "> Aviso: preços e informações são estimativas geradas por IA e podem estar errados. O orçamento não inclui passagens de ida e volta — confirme sempre os valores reais antes de reservar.",
    "",
    "## Orçamento",
    "",
    "| Item | Valor |",
    "|---|---|",
    `| Orçamento informado | ${brl(orc.orcamento_brl)} |`,
    `| Total estimado | ${brl(orc.total_brl)} |`,
    `| Por pessoa/dia | ${brl(orc.por_pessoa_dia_brl)} |`,
    ...Object.entries(ROTULOS_CATEGORIA).map(([k, r]) => `| ${r} | ${brl(orc.por_categoria[k])} |`),
    "",
  ];
  if (avisos.length) {
    linhas.push("## Avisos", "", ...avisos.map((a) => `- ${a}`), "");
  }
  for (const dia of roteiro.dias) {
    linhas.push(
      `## Dia ${dia.numero} — ${dia.titulo}`,
      "",
      `*Hospedagem:* ${brl(dia.hospedagem_brl)} · *Total do dia:* ${brl(subtotalDoDia(dia))}`,
      ""
    );
    for (const periodo of ["manha", "tarde", "noite"]) {
      const atividades = dia.atividades.filter((a) => a.periodo === periodo);
      if (!atividades.length) continue;
      linhas.push(`### ${ROTULOS_PERIODO[periodo]}`, "");
      for (const a of atividades) {
        linhas.push(`- **${a.nome}** (${ROTULO_SELO[a.categoria]}, ${brl(a.custo_brl)}): ${a.descricao}`);
      }
      linhas.push("");
    }
    if (dia.dica_do_dia) linhas.push(`> Dica do dia: ${dia.dica_do_dia}`, "");
  }
  const todosItensBagagem = obterListaCompletaBagagem(bagagem);
  if (todosItensBagagem.length) {
    linhas.push(
      "## Checklist de bagagem",
      "",
      ...todosItensBagagem.map(({ texto }) => `- [${estado.bagagemMarcada.has(texto) ? "x" : " "}] ${texto}`),
      ""
    );
  }
  if (Array.isArray(roteiro.dicas_gerais) && roteiro.dicas_gerais.length) {
    linhas.push("## Dicas gerais", "", ...roteiro.dicas_gerais.map((d) => `- ${d}`), "");
  }
  return linhas.join("\n");
}

function nomeArquivo(destino) {
  const base = destino
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 40);
  return `roteiro-${base || "viagem"}.md`;
}

export function baixarMarkdown() {
  if (!estado.ultimoRoteiro) return;
  const blob = new Blob([gerarMarkdown(estado.ultimoRoteiro)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = el("a", { attrs: { href: url, download: nomeArquivo(estado.ultimoRoteiro.dados.roteiro.destino) } });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  mostrarToast("Download do roteiro iniciado");
}

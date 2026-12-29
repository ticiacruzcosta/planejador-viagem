/* Estado em memória e cálculos determinísticos do simulador de orçamento e bagagem. */

export const estado = {
  emAndamento: false,
  servidorAcordadoEm: 0,
  ultimoRoteiro: null,
  atividadesExcluidas: new Set(),
  bagagemMarcada: new Set(),
  bagagemExtra: [],
  cacheExemplos: new Map(),
};

export function resetarInteracoes() {
  estado.atividadesExcluidas = new Set();
  estado.bagagemMarcada = new Set();
  estado.bagagemExtra = [];
}

export function calcularOrcamentoTotalSemExclusoes(roteiro) {
  let soma = 0;
  for (const dia of roteiro.dias || []) {
    soma += Number(dia.hospedagem_brl) || 0;
    for (const a of dia.atividades || []) {
      soma += Number(a.custo_brl) || 0;
    }
  }
  return soma;
}

export function calcularOrcamentoAtivo(pedido, roteiro) {
  const categorias = { hospedagem: 0, passeio: 0, refeicao: 0, transporte: 0 };
  for (const dia of roteiro.dias) {
    categorias.hospedagem += Number(dia.hospedagem_brl) || 0;
    dia.atividades.forEach((a, idx) => {
      const chave = `${dia.numero}-${idx}`;
      if (!estado.atividadesExcluidas.has(chave)) {
        categorias[a.categoria] = (categorias[a.categoria] || 0) + (Number(a.custo_brl) || 0);
      }
    });
  }
  const total = Object.values(categorias).reduce((s, v) => s + v, 0);
  const pessoasDia = (Number(pedido.viajantes) || 1) * (roteiro.dias.length || 1);
  return {
    orcamento_brl: pedido.orcamento_brl,
    total_brl: total,
    diferenca_brl: pedido.orcamento_brl - total,
    percentual_usado: Math.round((total / pedido.orcamento_brl) * 1000) / 10,
    por_pessoa_dia_brl: total / pessoasDia,
    por_categoria: categorias,
    dentro_do_orcamento: total <= pedido.orcamento_brl,
  };
}

export function subtotalDoDia(dia) {
  let soma = Number(dia.hospedagem_brl) || 0;
  dia.atividades.forEach((a, idx) => {
    if (!estado.atividadesExcluidas.has(`${dia.numero}-${idx}`)) {
      soma += Number(a.custo_brl) || 0;
    }
  });
  return soma;
}

export function obterListaCompletaBagagem(itensBase) {
  const vistos = new Set();
  const todos = [];
  for (const texto of itensBase || []) {
    const limpo = String(texto || "").trim();
    if (limpo && !vistos.has(limpo.toLowerCase())) {
      vistos.add(limpo.toLowerCase());
      todos.push({ texto: limpo, extra: false });
    }
  }
  for (const texto of estado.bagagemExtra) {
    const limpo = String(texto || "").trim();
    if (limpo && !vistos.has(limpo.toLowerCase())) {
      vistos.add(limpo.toLowerCase());
      todos.push({ texto: limpo, extra: true });
    }
  }
  return todos;
}

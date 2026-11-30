"""Roteiros de demonstração para os 3 Destinos Populares (sem gastar a API).

Importante: todos passam pelas MESMAS funções `calcular_orcamento()`,
`verificar_roteiro()` e `gerar_checklist_bagagem()` do fluxo real.
"""

from __future__ import annotations

from app.bagagem import gerar_checklist_bagagem
from app.orcamento import calcular_orcamento
from app.schemas import Atividade, Dia, PedidoRoteiro, RespostaRoteiro, RoteiroIA
from app.verificacao import verificar_roteiro


def _exemplo_lisboa() -> tuple[PedidoRoteiro, RoteiroIA]:
    pedido = PedidoRoteiro(
        destino="Lisboa, Portugal",
        dias=3,
        viajantes=2,
        orcamento_brl=3600.0,
        epoca="outubro (outono)",
        interesses=["cultura", "historia", "gastronomia"],
        ritmo="moderado",
        observacoes="Queremos andar no Elétrico 28 e provar pastéis de nata.",
    )
    roteiro = RoteiroIA(
        destino="Lisboa, Portugal",
        resumo=(
            "Três dias equilibrando os bairros históricos de Lisboa (Baixa, Alfama e Belém), "
            "com deslocamentos curtos de transporte público e paradas clássicas da gastronomia portuguesa."
        ),
        dias=[
            Dia(
                numero=1,
                titulo="Baixa, Chiado e Miradouros",
                hospedagem_brl=480.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Praça do Comércio, Rua Augusta e Elevador de Santa Justa",
                        descricao="Caminhada pelo centro histórico reconstruído após 1755, subindo até o mirante com vista para o Castelo.",
                        categoria="passeio",
                        custo_brl=65.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Almoço em tasca tradicional no Chiado",
                        descricao="Prato de bacalhau e bebida para duas pessoas em restaurante típico de bairro.",
                        categoria="refeicao",
                        custo_brl=220.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Pôr do sol no Miradouro de São Pedro de Alcântara e jantar no Bairro Alto",
                        descricao="Vista panorâmica gratuita seguida de petiscos portugueses e retorno de metrô.",
                        categoria="refeicao",
                        custo_brl=240.0,
                    ),
                ],
                dica_do_dia="Compre o cartão Viva Viagem recarregável na primeira estação de metrô para pagar menos em cada trecho.",
            ),
            Dia(
                numero=2,
                titulo="Alfama, Castelo e Elétrico 28",
                hospedagem_brl=480.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Passeio no Elétrico 28 e Castelo de São Jorge",
                        descricao="Embarque cedo no bondinho histórico até o topo da colina e visita às muralhas do castelo.",
                        categoria="passeio",
                        custo_brl=230.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Almoço e caminhada pelas vielas de Alfama",
                        descricao="Sardinhas grelhadas ou polvo em restaurante familiar próximo à Sé de Lisboa.",
                        categoria="refeicao",
                        custo_brl=210.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Passeio diário de transporte público (metrô e bonde)",
                        descricao="Bilhetes de 24h da rede Carris/Metro para o casal circular sem preocupação.",
                        categoria="transporte",
                        custo_brl=90.0,
                    ),
                ],
                dica_do_dia="Use calçados com solado aderente: as calçadas de pedra portuguesa em Alfama podem ser escorregadias.",
            ),
            Dia(
                numero=3,
                titulo="Belém Monumental e Beira-Tejo",
                hospedagem_brl=480.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Mosteiro dos Jerónimos, Padrão dos Descobrimentos e Torre de Belém",
                        descricao="Percurso a pé pela margem do Rio Tejo visitando os marcos das navegações portuguesas.",
                        categoria="passeio",
                        custo_brl=190.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Confeitaria tradicional de pastéis de nata e almoço em Belém",
                        descricao="Degustação de pastéis mornos com canela e refeição leve nos arredores dos jardins.",
                        categoria="refeicao",
                        custo_brl=195.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Trem urbano ida e volta pelo Cais do Sodré e jantar de despedida",
                        descricao="Deslocamento pela linha costeira e jantar em mercado gastronômico ribeirinho.",
                        categoria="refeicao",
                        custo_brl=260.0,
                    ),
                ],
                dica_do_dia="Em Belém, a fila para comer sentado costuma ser menor do que a fila do balcão para viagem.",
            ),
        ],
        dicas_gerais=[
            "Entradas como pão, queijo e azeitonas colocadas na mesa geralmente são cobradas à parte.",
            "Outubro tem dias agradáveis, mas venta bastante à noite perto do Rio Tejo.",
            "Muitos museus públicos fecham às segundas-feiras.",
        ],
    )
    return pedido, roteiro


def _exemplo_chapada() -> tuple[PedidoRoteiro, RoteiroIA]:
    pedido = PedidoRoteiro(
        destino="Chapada Diamantina, BA",
        dias=3,
        viajantes=2,
        orcamento_brl=2800.0,
        epoca="maio (estação seca)",
        interesses=["natureza", "aventura", "cultura"],
        ritmo="moderado",
        observacoes="Base em Lençóis, foco em trilhas e cachoeiras clássicas.",
    )
    roteiro = RoteiroIA(
        destino="Chapada Diamantina, BA",
        resumo=(
            "Roteiro com base na vila histórica de Lençóis, combinando os poços cristalinos, "
            "grutas e o pôr do sol clássico no Morro do Pai Inácio."
        ),
        dias=[
            Dia(
                numero=1,
                titulo="Roteiro das Grutas e Morro do Pai Inácio",
                hospedagem_brl=320.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Rio Mucugezinho, Poço do Diabo e Gruta da Lapa Doce",
                        descricao="Caminhada leve até a cachoeira para banho e travessia guiada pela gruta calcária.",
                        categoria="passeio",
                        custo_brl=340.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Almoço regional e Gruta da Pratinha com Lagoa Azul",
                        descricao="Buffet de comida sertaneja caseira e tarde em águas cristalinas.",
                        categoria="refeicao",
                        custo_brl=220.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Subida ao Morro do Pai Inácio e jantar em Lençóis",
                        descricao="Vista 360 graus dos chapadões ao entardecer e jantar nas ruas de pedra de Lençóis.",
                        categoria="refeicao",
                        custo_brl=190.0,
                    ),
                ],
                dica_do_dia="Leve dinheiro em espécie ou Pix: alguns atrativos rurais têm sinal instável para cartão.",
            ),
            Dia(
                numero=2,
                titulo="Cachoeira do Mosquito e Serrano",
                hospedagem_brl=320.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Trilha e banho na Cachoeira do Mosquito",
                        descricao="Acesso por escadaria de madeira até a base da queda d'água cercada por paredões.",
                        categoria="passeio",
                        custo_brl=260.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Almoço em fazenda local e Caldeirões do Serrano",
                        descricao="Refeição típica seguida de caminhada a pé saindo do centro de Lençóis até as piscinas naturais.",
                        categoria="refeicao",
                        custo_brl=180.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Transporte local 4x4 compartilhado entre atrativos",
                        descricao="Deslocamento em veículo de agência local pelas estradas de terra.",
                        categoria="transporte",
                        custo_brl=160.0,
                    ),
                ],
                dica_do_dia="No Poço Azul e na Pratinha não é permitido usar protetor solar ou repelente antes de entrar na água.",
            ),
            Dia(
                numero=3,
                titulo="Ribeirão do Meio e Centro Histórico de Lençóis",
                hospedagem_brl=320.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Trilha do Ribeirão do Meio (escorrega natural)",
                        descricao="Caminhada de 45 minutos em mata preservada até o grande poço com tobogã natural de pedra.",
                        categoria="passeio",
                        custo_brl=0.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Almoço com godó de banana e café especial da Chapada",
                        descricao="Prato tradicional da época do garimpo e degustação de café arábica cultivado na altitude.",
                        categoria="refeicao",
                        custo_brl=170.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Jantar de despedida na Rua das Pedras",
                        descricao="Restaurante de culinária baiana no centro tombado pelo IPHAN.",
                        categoria="refeicao",
                        custo_brl=180.0,
                    ),
                ],
                dica_do_dia="Comece as trilhas antes das 8h30 para aproveitar a luz do sol dentro dos cânions.",
            ),
        ],
        dicas_gerais=[
            "Maio marca o início da estação seca: trilhas mais firmes e cachoeiras ainda cheias.",
            "Sempre contrate guias credenciados para trilhas de longa distância.",
        ],
    )
    return pedido, roteiro


def _exemplo_gramado() -> tuple[PedidoRoteiro, RoteiroIA]:
    pedido = PedidoRoteiro(
        destino="Gramado e Canela, RS",
        dias=3,
        viajantes=2,
        orcamento_brl=3000.0,
        epoca="julho (inverno)",
        interesses=["gastronomia", "natureza", "cultura"],
        ritmo="tranquilo",
        observacoes="Viagem em casal, preferência por passeios aconchegantes e fondue.",
    )
    roteiro = RoteiroIA(
        destino="Gramado e Canela, RS",
        resumo=(
            "Três dias em ritmo tranquilo pela Serra Gaúcha, combinando o Lago Negro, "
            "a Cascata do Caracol em Canela e uma sequência clássica de fondue no frio."
        ),
        dias=[
            Dia(
                numero=1,
                titulo="Centro de Gramado e Lago Negro",
                hospedagem_brl=450.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Rua Coberta, Igreja Matriz São Pedro e Fonte do Amor Eterno",
                        descricao="Passeio tranquilo a pé pelo centro em estilo enxaimel e parada para chocolate quente.",
                        categoria="passeio",
                        custo_brl=70.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Caminhada no Lago Negro e almoço serrano",
                        descricao="Volta pelas margens arborizadas com pinheiros importados da Floresta Negra e almoço caseiro.",
                        categoria="refeicao",
                        custo_brl=210.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Sequência tradicional de fondue (queijo, carnes e chocolate)",
                        descricao="Jantar completo para o casal em restaurante aquecido com lareira.",
                        categoria="refeicao",
                        custo_brl=340.0,
                    ),
                ],
                dica_do_dia="Reserve o restaurante de fondue com antecedência nas noites de julho.",
            ),
            Dia(
                numero=2,
                titulo="Canela: Cascata do Caracol e Catedral de Pedra",
                hospedagem_brl=450.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Parque do Caracol e mirantes da cascata",
                        descricao="Trilhas ecológicas acessíveis com vista frontal para a queda livre de 131 metros.",
                        categoria="passeio",
                        custo_brl=160.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Catedral de Pedra de Canela e café colonial completo",
                        descricao="Parada na igreja gótica e mesa farta com pães, cucas, queijos, vinhos e doces coloniais.",
                        categoria="refeicao",
                        custo_brl=260.0,
                    ),
                    Atividade(
                        periodo="noite",
                        nome="Deslocamento por aplicativo entre Gramado e Canela",
                        descricao="Corridas curtas pela Avenida das Hortênsias que liga as duas cidades.",
                        categoria="transporte",
                        custo_brl=85.0,
                    ),
                ],
                dica_do_dia="Quem almoça ou faz lanche no café colonial geralmente não precisa de jantar pesado à noite.",
            ),
            Dia(
                numero=3,
                titulo="Roteiro Rural, Vinícola e Chocolates Artesanais",
                hospedagem_brl=450.0,
                atividades=[
                    Atividade(
                        periodo="manha",
                        nome="Visita a fábrica artesanal de chocolates e Praça das Etnias",
                        descricao="Degustação gratuita do processo de fabricação e compra de pães de forno a lenha dos colonos.",
                        categoria="passeio",
                        custo_brl=60.0,
                    ),
                    Atividade(
                        periodo="tarde",
                        nome="Almoço italiano com galeto al primo canto e polenta brustolada",
                        descricao="Mesa típica da imigração italiana com sopa de capeletti, massas e galeto.",
                        categoria="refeicao",
                        custo_brl=230.0,
                    ),
                ],
                dica_do_dia="Na Praça das Etnias, as cucas saem quentes dos fornos a lenha por volta das 10h30.",
            ),
        ],
        dicas_gerais=[
            "Julho pode ter temperaturas próximas de 5°C à noite: use segunda pele térmica.",
            "Gramado e Canela são coladas (apenas 7 km de distância entre os centros).",
        ],
    )
    return pedido, roteiro


EXEMPLOS = {
    "lisboa": _exemplo_lisboa,
    "chapada": _exemplo_chapada,
    "gramado": _exemplo_gramado,
}


def obter_exemplo(chave: str = "lisboa") -> tuple[PedidoRoteiro, RespostaRoteiro]:
    """Retorna o exemplo correspondente a 'lisboa', 'chapada' ou 'gramado'."""
    texto = (chave or "lisboa").lower()
    if "chapada" in texto:
        construtor = EXEMPLOS["chapada"]
    elif "gramado" in texto or "canela" in texto:
        construtor = EXEMPLOS["gramado"]
    else:
        construtor = EXEMPLOS["lisboa"]

    pedido, roteiro = construtor()
    resposta = RespostaRoteiro(
        roteiro=roteiro,
        orcamento=calcular_orcamento(roteiro, pedido),
        avisos=verificar_roteiro(roteiro, pedido),
        corrigido=False,
        checklist_bagagem=gerar_checklist_bagagem(pedido),
    )
    return pedido, resposta

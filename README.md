# Voyage IA — Planejador de Viagem com IA

> **[CONFIRMAR]** Na interface web (`static/index.html` e `static/privacidade.html`) o projeto usa a marca **Voyage / Voyage IA — Planejador de Viagem com IA**, enquanto no backend (`app/main.py`) o título registrado é **Planejador de Viagem com IA**. Confirme qual título oficial prefere manter no topo.

[![Testes Automatizados](https://github.com/ticiacruzcosta/planejador-viagem/actions/workflows/testes.yml/badge.svg)](https://github.com/ticiacruzcosta/planejador-viagem/actions/workflows/testes.yml)

**Aplicação em produção (Render):** [https://planejador-viagem.onrender.com/](https://planejador-viagem.onrender.com/) **[CONFIRMAR se a URL pública permanece ativa]**

![Prévia da interface do Planejador de Viagem com IA](docs/preview.svg)
> **[CONFIRMAR]** O arquivo `docs/preview.svg` exibe a paleta anterior (azul-marinho e laranja), enquanto `static/style.css` aplica o redesign Soft UI Índigo e Violeta (`v=18`). Verifique se deseja atualizar a imagem de prévia.

---

## Descrição

Aplicação web completa — com backend em **FastAPI** (Python) e frontend estático em **HTML, CSS e JavaScript (ES Modules)** — que gera **roteiros de viagem personalizados dia a dia** (divididos em manhã, tarde e noite), acompanhados de **painel interativo de orçamento por categoria** e **checklist de bagagem**.

A geração utiliza o modelo **Google Gemini** com saída estruturada em JSON, combinada com regras determinísticas no servidor sob o princípio **"a IA sugere, o código confere"**: todas as validações, somas financeiras e auditorias de regras são executadas pelo código Python, não pelo modelo de linguagem.

---

## O Problema

Solicitar um roteiro de viagem diretamente a um chatbot em texto livre apresenta falhas recorrentes para quem planeja uma viagem real:

- **Erros aritméticos:** modelos de linguagem erram com frequência somas de despesas, subtotais por categoria, arredondamentos de centavos e cálculo de gasto médio por pessoa/dia.
- **Quebra de restrições do pedido:** a IA pode devolver uma quantidade de dias diferente da solicitada, ignorar o ritmo diário de passeios ou ultrapassar o orçamento informado sem alertar.
- **Formato imprevisível:** respostas em texto corrido (ou com marcações extras e valores inválidos/negativos) dificultam a exibição organizada e a simulação de custos em uma interface.
- **Risco de segurança e cota:** chamar a API de IA diretamente pelo navegador exporia a chave secreta no cliente e deixaria a cota vulnerável a abusos e ataques de *prompt injection*.

---

## A Solução

O projeto trata o modelo de linguagem como um **componente não confiável** e isola responsabilidades entre IA e código:

1. **Backend intermediário (`app/main.py`):** mantém a `GEMINI_API_KEY` exclusivamente no servidor (via variável de ambiente) e aplica limites de requisição, controle de concorrência, timeout e idempotência antes de acionar o modelo.
2. **Contratos rígidos de entrada e saída (`app/schemas.py`):** valida os parâmetros enviados pelo usuário com **Pydantic** em modo estrito (`PedidoRoteiro`) e exige que o Gemini responda exatamente no schema JSON `RoteiroIA` (`Roteiro > Dia > Atividade`), convertendo eventuais custos negativos ou não finitos em `0.0`.
3. **Aritmética financeira 100% em Python (`app/orcamento.py`):** o prompt proíbe a IA de calcular totais e o schema descarta qualquer campo extra; o servidor recalcula hospedagem, passeios, refeições, transporte, saldo, percentual utilizado e média por pessoa/dia usando `decimal.Decimal` (`ROUND_HALF_UP`).
4. **Verificação e autocorreção controlada (`app/verificacao.py` e `app/planejador.py`):** o servidor confere se o número de dias corresponde ao pedido, se o custo total não excede **110% do orçamento** e se cada dia respeita a quantidade de atividades do ritmo escolhido. Caso encontre divergências, realiza **no máximo uma** nova chamada à IA listando os erros exatos; se alguma divergência persistir, entrega o roteiro acompanhado de avisos claros na interface.

```mermaid
flowchart LR
  N["Navegador<br/>HTML + CSS + JS"] -->|"POST /api/roteiro"| A["FastAPI<br/>Validação + Rate Limit"]
  A -->|"Prompt isolado + Schema JSON"| G["Google Gemini"]
  G -->|"JSON estruturado"| A
  A -->|"Auditoria + Cálculo Decimal + Bagagem"| N
```

---

## Funcionalidades

- **Configuração completa da viagem:**
  - Destino (`2` a `80` caracteres), época da viagem (`2` a `40` caracteres, com atalhos rápidos de estações/feriado), duração (`1` a `14` dias), grupo (`1` a `10` viajantes), orçamento no destino (`100` a `1.000.000` BRL, com atalhos de valor), seleção de `1` a `10` interesses (`cultura`, `historia`, `gastronomia`, `natureza`, `praia`, `aventura`, `compras`, `vida noturna`, `arte`, `familia`), ritmo (`tranquilo`, `moderado`, `intenso`) e observações opcionais (até `300` caracteres).
  - Cálculo instantâneo no formulário da diária média por pessoa (com indicação de *"orçamento apertado"* quando abaixo de `80,00` BRL por pessoa/dia).
  - Busca rápida no topo da página (*Hero*) que preenche o destino e conduz ao formulário.
- **Roteiros de demonstração sem custo de API (`GET /api/exemplo`):**
  - Três destinos populares pré-configurados — **Lisboa, Portugal**, **Chapada Diamantina, BA** e **Gramado e Canela, RS** — que funcionam mesmo sem `GEMINI_API_KEY` e passam pelas mesmas funções de cálculo e verificação do servidor.
- **Painel e simulador de orçamento em tempo real:**
  - Indicadores de total estimado, valor restante ou excedente, gasto por pessoa/dia, barra de progresso percentual e gráfico segmentado por categoria (`Hospedagem`, `Passeios`, `Refeições` e `Transporte`).
  - Simulador interativo: permite desmarcar ou remarcar atividades individuais nos dias do roteiro para recalcular a economia na hora, com botão para restaurar todas as atividades.
- **Programação dia a dia e mapa:**
  - Navegação por abas de dias (`Dia 1`, `Dia 2`, ..., `Todos`) com suporte a setas do teclado (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
  - Atividades organizadas por período (`Manhã`, `Tarde`, `Noite`) com categoria, custo estimado (ou selo `Grátis`), dica do dia, dicas gerais, painel expansível de auditoria técnica do servidor e atalho **"Ver no mapa"** (abre busca no Google Maps para passeios e refeições).
- **Checklist de bagagem interativo:**
  - Lista inicial gerada deterministicamente em Python conforme os interesses e palavras-chave climáticas da época (`frio`/`inverno` ou `calor`/`verão`), sem gastar tokens da IA.
  - Barra de progresso da mala, marcação de itens concluídos e inclusão/remoção de até `20` itens extras personalizados pelo usuário.
- **Histórico local, exportação e compartilhamento:**
  - Persistência automática no `localStorage` do último roteiro aberto, das simulações de orçamento/bagagem e de uma barra de **roteiros recentes** (até `4` viagens salvas no dispositivo).
  - Ações para **copiar como texto**, **compartilhar** (via Web Share API no celular ou fallback para WhatsApp), **imprimir / salvar em PDF** (com layout dedicado em `@media print`) e **baixar em Markdown (`.md`)**.
- **Experiência resiliente, modo offline e acessibilidade:**
  - Detecção de *cold start* do servidor (`/api/saude`) com barra de progresso enquanto a instância acorda, feedback de etapas durante a geração, aviso específico quando a IA passa de `20s` e botão de cancelamento (`AbortController`).
  - Monitoramento de perda e retorno de conexão (`offline`/`online`), mantendo o roteiro já carregado acessível para leitura sem internet.
  - Alternância manual e automática de **tema claro/escuro**, navegação inferior móvel (`bottom-nav`), adaptação ao teclado virtual no celular, respeito a `prefers-reduced-motion` e aviso para navegadores antigos sem suporte a ES Modules (`nomodule`).

---

## Tecnologias

### Backend
- **Python 3.12** (`3.12.8` configurado em `render.yaml`)
- **FastAPI** (`>=0.115,<1`) e **Starlette** (rotas HTTP, arquivos estáticos e middleware ASGI de segurança)
- **Uvicorn** (`uvicorn[standard]>=0.30,<1`) como servidor ASGI
- **Google GenAI SDK** (`google-genai>=1.0`) para integração assíncrona com o **Google Gemini**
- **Pydantic v2** (`pydantic>=2.7,<3`) para validação estrita e geração do JSON Schema
- **python-dotenv** (`>=1.0,<2`) para leitura de variáveis locais em `.env`

### Frontend
- **HTML5** semântico (`static/index.html` e `static/privacidade.html`)
- **CSS3** puro (`static/style.css`) com Design Tokens, modo escuro, responsividade mobile e regras de impressão (`@media print`)
- **JavaScript Vanilla (ES Modules)** nativo (`static/js/*.js`), sem frameworks externos e sem etapa de build/bundler
- **Fontes e mídias locais** (`Plus Jakarta Sans` em WOFF2 e imagens locais em `static/`)

### Testes, CI e Deploy
- **Pytest** (`>=8,<10`) e **HTTPX** (`>=0.27`) com `TestClient` e dublê `ClienteFalso` (testes 100% offline, sem consumir cota da API)
- **GitHub Actions** (`.github/workflows/testes.yml`) rodando a suíte em cada `push` ou `pull_request` na branch `main`
- **Render Blueprint** (`render.yaml`) para implantação automatizada com verificação de integridade em `/api/saude`
- **Dev Containers / GitHub Codespaces** (`.devcontainer/devcontainer.json`)

---

## Como Rodar Localmente

### Pré-requisitos
- **Python 3.12** ou superior.
- Uma chave de API do Google Gemini gerada no [Google AI Studio](https://aistudio.google.com/apikey) (opcional apenas se quiser testar os roteiros de exemplo em `/api/exemplo`, que funcionam sem chave).

### Passo a passo

1. **Clone o repositório e acesse a pasta do projeto:**
   ```bash
   git clone https://github.com/ticiacruzcosta/planejador-viagem.git
   cd planejador-viagem
   ```

2. **Crie e ative um ambiente virtual:**
   ```powershell
   # Windows (PowerShell)
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   ```
   ```bash
   # Linux / macOS
   python3 -m venv .venv
   source .venv/bin/activate
   ```

3. **Instale as dependências (incluindo ferramentas de teste):**
   ```bash
   pip install -r requirements-dev.txt
   ```
   *(Para instalar apenas as dependências de produção da API, use `pip install -r requirements-api.txt`.)*

4. **Configure as variáveis de ambiente:**
   ```powershell
   # Windows (PowerShell)
   Copy-Item .env.example .env
   ```
   ```bash
   # Linux / macOS
   cp .env.example .env
   ```
   Abra o arquivo `.env` e preencha `GEMINI_API_KEY` com a sua chave.

   | Variável | Padrão no código | Descrição |
   |---|---|---|
   | `GEMINI_API_KEY` | *(vazio)* | Chave da API do Google Gemini (obrigatória para `POST /api/roteiro`). |
   | `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Nome do modelo Gemini utilizado **[CONFIRMAR disponibilidade/cota na sua chave]**. |
   | `RATE_LIMIT_MAX` | `5` | Máximo de roteiros gerados por IP dentro da janela de tempo. |
   | `RATE_LIMIT_WINDOW` | `600` | Duração da janela do limite por IP, em segundos (10 minutos). |
   | `DAILY_LIMIT` | `150` | Limite diário global de chamadas à IA somando todos os IPs (24h). |
   | `GEMINI_TIMEOUT` | `90` | Tempo limite total (em segundos) aguardando a geração do roteiro. |
   | `GEMINI_MAX_OUTPUT_TOKENS` | `4096` | Teto de tokens de saída por chamada ao modelo (limitado a `8192` no código). |
   | `MAX_CONCURRENT_IA` | `5` | Número máximo de gerações simultâneas na IA antes de retornar `503`. |
   | `RATE_LIMIT_BURST_PER_MIN` | `60` | Teto bruto de `POST /api/roteiro` por IP/minuto no middleware (inclui `422`). |

5. **Inicie o servidor local:**
   ```bash
   uvicorn app.main:app --reload
   ```
   Acesse no navegador: `http://127.0.0.1:8000`

6. **Execute a suíte de testes automatizados:**
   ```bash
   pytest
   ```
   *(Ou `pytest -v` para saída detalhada. Nenhum teste faz chamadas reais à API do Gemini.)*

> **Alternativa com Dev Container / Codespaces:** o repositório inclui `.devcontainer/devcontainer.json`, que configura Python 3.12, instala `requirements-dev.txt` e inicia automaticamente o `uvicorn` na porta `8000`.

---

## Estrutura de Pastas

```text
planejador-viagem-site/
├── .devcontainer/
│   └── devcontainer.json          # Configuração pronta para VS Code Dev Containers / Codespaces
├── .github/
│   └── workflows/
│       └── testes.yml             # Pipeline de CI no GitHub Actions (Python 3.12 + pytest)
├── app/
│   ├── __init__.py
│   ├── main.py                    # Fábrica FastAPI, rotas (/api/saude, /api/exemplo, /api/roteiro), idempotência e montagem do static/
│   ├── config.py                  # Leitura tipada e valores padrão das variáveis de ambiente
│   ├── schemas.py                 # Contratos Pydantic: PedidoRoteiro, RoteiroIA (Dia, Atividade) e RespostaRoteiro (Orcamento)
│   ├── prompts.py                 # Prompt de sistema, regras anti-injection e montagem de <pedido> e correção
│   ├── cliente_ia.py              # Protocolo ClienteIA e implementação assíncrona ClienteGemini (google-genai)
│   ├── planejador.py              # Orquestração: chamada à IA -> extração/validação JSON -> verificação -> até 1 correção
│   ├── orcamento.py               # Cálculos financeiros determinísticos com Decimal (categorias, total, saldo e pessoa/dia)
│   ├── verificacao.py             # Auditoria de dias solicitados, ritmo diário de atividades e tolerância de 110% do orçamento
│   ├── bagagem.py                 # Geração determinística do checklist de mala por interesse e clima da época
│   ├── exemplo.py                 # Roteiros estáticos de demonstração (Lisboa, Chapada Diamantina e Gramado/Canela)
│   ├── limpeza.py                 # Normalização Unicode NFKC e remoção de caracteres de controle e delimitadores (< > { } ` \)
│   ├── rate_limit.py              # Limitador em memória (janela deslizante por IP + teto diário global de 24h)
│   └── seguranca.py               # Middleware ASGI: cabeçalhos HTTP de segurança, limite de corpo de 16 KB e anti-flood
├── docs/
│   └── preview.svg                # Ilustração vetorial de prévia da interface
├── static/
│   ├── index.html                 # Página principal da aplicação (SPA dividida por abas de navegação)
│   ├── privacidade.html           # Página explicativa de privacidade e tratamento de dados (LGPD)
│   ├── style.css                  # Folha de estilos única (tokens CSS, tema claro/escuro, mobile e impressão)
│   ├── favicon.svg                # Ícone da aplicação
│   ├── hero-viagem.jpg            # Fotografia de destaque da seção Hero
│   ├── destino-lisboa.jpg         # Fotografia do cartão de Lisboa
│   ├── destino-chapada.jpg        # Fotografia do cartão da Chapada Diamantina
│   ├── destino-gramado.jpg        # Fotografia do cartão de Gramado e Serra
│   ├── fonts/                     # Fontes locais WOFF2 (Plus Jakarta Sans usada no CSS e arquivos Playfair Display)
│   └── js/
│       ├── main.js                # Ponto de entrada: orquestra geração, exemplos, progresso, cancelamento e restauração
│       ├── api.js                 # Cliente HTTP, despertar do servidor (/api/saude), Idempotency-Key e tradução de erros
│       ├── conexao.js             # Detecção de modo offline/online e faixa de reconexão
│       ├── dom.js                 # Criação segura de elementos DOM (textContent), formatação BRL e toast
│       ├── export.js              # Exportação para Markdown (.md), texto puro, área de transferência e WhatsApp/Web Share
│       ├── navegador-antigo.js    # Fallback em ES5 (nomodule) para alertar navegadores sem suporte a ES Modules
│       ├── render.js              # Renderização de skeleton, painel de orçamento, filtro de dias, atividades e bagagem
│       ├── state.js               # Estado em memória e recálculo local do simulador de orçamento e mala
│       ├── storage.js             # Persistência versionada no localStorage (estado v2, migração v1, histórico e tema)
│       └── ui.js                  # Controlador do formulário, validações locais, abas, acordeão e teclado móvel
├── tests/
│   ├── conftest.py                # Fixtures compartilhadas, TestClient e ClienteFalso (sem chamadas externas)
│   ├── test_api.py                # Testes de rotas, códigos HTTP (200/413/422/429/502/503/504), idempotência e rate limit
│   ├── test_orcamento.py          # Testes unitários de somas por categoria, arredondamento Decimal e casos de borda
│   ├── test_parsing.py            # Testes de extração JSON (puro, cercas markdown, texto ao redor e custos negativos)
│   ├── test_seguranca.py          # Testes de CSP, ausência de chaves em static/, proibição de innerHTML e prompt injection
│   ├── test_validacao.py          # Testes de limites estritos do Pydantic e mensagens 422 traduzidas sem vazar detalhes internos
│   └── test_verificacao.py        # Testes das regras de dias, ritmo, teto de 110% e limite máximo de 1 correção
├── .env.example                   # Modelo de variáveis de ambiente sem segredos
├── .gitignore                     # Exclusão de .env, .venv, caches e arquivos temporários
├── pytest.ini                     # Configuração do Pytest
├── render.yaml                    # Blueprint de deploy para o Render
├── requirements-api.txt           # Dependências enxutas de produção
├── requirements.txt               # Atalho para requirements-api.txt
└── requirements-dev.txt           # Dependências de produção + pytest e httpx
```

---

## Fonte dos Dados

- **Roteiros personalizados (`POST /api/roteiro`):** o conteúdo descritivo (atrações, descrições, dicas e estimativas unitárias de hospedagem e atividades) é gerado sob demanda pelo modelo **Google Gemini** (`google-genai`), usando apenas o conhecimento interno do modelo e os parâmetros enviados no pedido. **Não há consulta em tempo real** a APIs externas de hotéis, passagens, restaurantes, câmbio ou clima.
- **Roteiros de demonstração (`GET /api/exemplo`):** textos e valores unitários fixos escritos no próprio código-fonte (`app/exemplo.py`) para Lisboa, Chapada Diamantina e Gramado/Canela, processados em tempo de execução pelas funções reais de orçamento, verificação e bagagem.
- **Totais e indicadores financeiros (`app/orcamento.py` e `static/js/state.js`):** calculados deterministicamente pelo código a partir dos custos unitários de cada dia e atividade.
- **Checklist de bagagem (`app/bagagem.py`):** montado por regras determinísticas internas em Python com base nos interesses marcados e em palavras-chave de clima identificadas no campo `epoca`.
- **Links geográficos (`static/js/render.js`):** gerados dinamicamente como URLs de pesquisa para o Google Maps (`https://www.google.com/maps/search/?api=1&query=...`) combinando o nome da atividade e o destino.
- **Imagens e tipografia (`static/`):** arquivos estáticos locais servidos diretamente pela aplicação. **[CONFIRMAR origem e licença das imagens `hero-viagem.jpg`, `destino-lisboa.jpg`, `destino-chapada.jpg` e `destino-gramado.jpg`, caso deseje registrar créditos de mídia]**.

---

## Decisões Técnicas

- **Separação entre geração probabilística e cálculo determinístico:** o prompt instrui a IA a estimar apenas valores individuais por item e nunca somar; o servidor usa `Decimal` com `ROUND_HALF_UP` para eliminar erros de ponto flutuante e alucinações matemáticas. Para manter honestidade na média diária, `calcular_orcamento()` divide pelo número de dias efetivamente retornados no roteiro (`len(roteiro.dias)`).
- **Autocorreção limitada por construção (sem `while`):** em `app/planejador.py`, a etapa de correção semântica usa um único bloco `if problemas:`. Se a primeira resposta vier com JSON inválido, há no máximo 1 repetição; se houver falha nas regras de negócio (dias, ritmo ou teto de 110% do orçamento), há no máximo 1 pedido de correção enviando o histórico (`user` -> `model` -> `user`). Caso a tentativa de correção falhe na API ou retorne JSON quebrado, o sistema preserva o primeiro roteiro válido com aviso ao usuário em vez de descartar o resultado.
- **Desacoplamento da IA via `Protocol` (`ClienteIA`):** `app/cliente_ia.py` define uma interface mínima (`gerar`) e importa `google.genai` apenas dentro de `ClienteGemini.__init__`. Isso permite injetar `ClienteFalso` nos testes sem carregar o SDK nem depender de rede ou chave de API.
- **Ordem intencional de checagens e proteção de cota em múltiplas camadas:**
  1. **Anti-flood bruto no middleware ASGI (`SegurancaMiddleware`):** limita `POST /api/roteiro` por IP/minuto (`60/min` por padrão) e barra corpos maiores que **16 KB** (`413`, inclusive em `Transfer-Encoding: chunked`) antes do parsing JSON.
  2. **Validação Pydantic antes do rate limit de IA:** pedidos com campos inválidos retornam `422` com mensagens traduzidas sem consumir a cota do usuário.
  3. **Deduplicação e idempotência:** suporte ao cabeçalho `Idempotency-Key` (cache em memória por 5 minutos, até 200 entradas) e reaproveitamento de tarefas idênticas simultâneas do mesmo IP (`asyncio.shield`), evitando cobrança dupla em cliques repetidos ou retentativas de rede.
  4. **Controle de concorrência e rate limit duplo:** trava de chamadas simultâneas à IA (`MAX_CONCURRENT_IA=5`, retornando `503` com `Retry-After: 10`) combinada com janela deslizante por IP (`5` a cada `600s`) e teto global de 24 horas (`150/dia`).
- **Defesa contra *Prompt Injection*, XSS e exposição de superfície:**
  - *Prompt injection:* `app/limpeza.py` aplica normalização `NFKC`, remove caracteres de controle/quebras de linha e apaga `< > { } ` \`, impedindo o fechamento prematuro das tags `<pedido>` e `<observacoes_usuario>`.
  - *Prevenção de XSS:* nenhum arquivo em `static/js/` utiliza `innerHTML`, `outerHTML` ou `insertAdjacentHTML` (regra garantida por teste em `tests/test_seguranca.py`); toda a interface é montada com `document.createElement` e `textContent`.
  - *Cabeçalhos e superfície mínima:* `Content-Security-Policy` restritiva (`default-src 'self'`, sem `'unsafe-inline'` e sem recursos externos), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` restritiva e desativação de `/docs`, `/redoc` e `/openapi.json`.
- **Frontend modular sem bundler:** uso direto de ES Modules nativos reduz complexidade de build no deploy, elimina dependências Node.js e inclui tratamento explícito no cliente para despertar instâncias gratuitas do Render (`garantirServidorAcordado`).

---

## Limitações Conhecidas

- **Preços e informações são estimativas da IA:** os valores de hospedagem, alimentação, passeios e transporte não vêm de cotação em tempo real e podem estar desatualizados ou incorretos. A IA também pode sugerir atrações fechadas para manutenção ou fora de funcionamento em determinado dia/época.
- **Passagens de ida e volta fora do cálculo:** o orçamento planejado cobre exclusivamente gastos no destino (hospedagem, refeições, passeios e transporte urbano/local).
- **Sem validação geográfica ou factual das atrações:** o servidor audita número de dias, quantidade de atividades por ritmo e teto financeiro de 110%, mas não verifica em base cartográfica se uma atração existe nem se o tempo de deslocamento entre bairros é viável.
- **Estabelecimentos privados descritos por categoria:** por regra explícita no `PROMPT_SISTEMA` (para evitar invenção de empresas inexistentes), o modelo não cita nomes específicos de hotéis, bares ou restaurantes — apenas descreve o tipo de local e a região, nomeando somente atrações turísticas públicas conhecidas.
- **Rate limit e caches em memória local:** o limitador de taxa, o cache de idempotência e o mapa de requisições em andamento vivem na memória RAM do processo Python; portanto, são zerados quando o servidor reinicia e não são compartilhados entre múltiplos processos/instâncias.
- **Dependência de proxy reverso para IP real:** em produção (`render.yaml`), o Uvicorn utiliza `--proxy-headers --forwarded-allow-ips="*"` para ler `X-Forwarded-For`. Se executado fora de um proxy confiável que sobrescreva esse cabeçalho, o limite por IP poderia ser contornado (embora o **limite diário global** continue protegendo a cota total da chave).
- **Hibernação no plano gratuito:** implantado no plano `free` do Render, o servidor entra em suspensão após inatividade, fazendo o primeiro acesso demorar até cerca de 1 minuto para responder.
- **Armazenamento restrito ao navegador local:** o histórico (máximo de 4 roteiros) e as personalizações da mala/orçamento ficam apenas no `localStorage` do aparelho usado, sem sincronização entre dispositivos.

---

## Próximos Passos

- **Rate limit e cache distribuídos com Redis:** persistir contadores de taxa e chaves de idempotência fora da memória do processo para suportar reinícios e múltiplas instâncias.
- **Streaming progressivo da geração:** transmitir e renderizar cada dia do roteiro à medida que o modelo responde, reduzindo o tempo percebido de espera em viagens mais longas.
- **Testes de ponta a ponta (E2E) com Playwright:** automatizar testes dos fluxos interativos do navegador (simulador de orçamento, abas, checklist de bagagem e modo offline).
- **[CONFIRMAR]** Verifique se deseja manter apenas estes próximos passos já documentados no projeto ou incluir novas metas de evolução.

---

## Aviso de Privacidade e Saúde

### Privacidade e Proteção de Dados
- **Sem cadastro e sem rastreamento:** o site não exige conta ou login, não utiliza cookies, não carrega Google Analytics nem scripts, fontes ou imagens de terceiros.
- **Envio mínimo para a IA:** os campos preenchidos no formulário (destino, dias, viajantes, orçamento, época, interesses, ritmo e observações) são enviados à API **Google Gemini** unicamente para gerar o roteiro. **Não digite dados pessoais ou sensíveis** (como nome, CPF, telefone, e-mail ou dados médicos identificáveis) no campo de observações.
- **Logs sem conteúdo do usuário:** os registros do servidor (`app/planejador.py`) gravam apenas métricas técnicas (`dias`, `tentativas`, `corrigido`, contagem de `avisos` e `tempo_s`), sem registrar o destino pesquisado nem os textos livres digitados.
- **Uso efêmero de IP e controle local:** o endereço IP é mantido apenas temporariamente em memória para prevenção de abuso (rate limit), sem gravação em disco ou banco de dados. Roteiros salvos, histórico e marcações da mala ficam exclusivamente no `localStorage` do navegador do usuário e podem ser removidos a qualquer momento. Links externos (Google Maps e WhatsApp) só são abertos mediante clique do usuário. A política completa está disponível em `/privacidade.html`.

### Saúde, Segurança e Uso das Informações
- Embora o checklist automático (`app/bagagem.py`) inclua lembretes gerais de preparação — como medicamentos de uso contínuo, kit básico de primeiros socorros, protetor solar, repelente e vestuário adequado ao clima — e os roteiros tragam dicas práticas, **o conteúdo gerado tem caráter exclusivamente informativo e recreativo**.
- **Não substitui orientação profissional ou oficial:** o sistema não avalia condições de saúde, exigências sanitárias/vacinais, restrições alimentares severas, preparo físico para trilhas/altitude nem condições meteorológicas ou de segurança pública em tempo real. Sempre confirme preços, horários, regras de visitação, exigências de visto/vacinação e recomendações médicas e de autoridades locais antes de reservar ou viajar. **[CONFIRMAR se deseja manter esta redação para o aviso de saúde/segurança]**.

---

## Autoria

- **Autoria / Repositório:** [`@ticiacruzcosta`](https://github.com/ticiacruzcosta) — [github.com/ticiacruzcosta/planejador-viagem](https://github.com/ticiacruzcosta/planejador-viagem)
- **Nome completo e contatos:** **[CONFIRMAR nome completo de exibição, LinkedIn e/ou e-mail, pois não constam no código-fonte]**
- **Licença:** **[CONFIRMAR licença do projeto — não há arquivo `LICENSE` no repositório atual]**

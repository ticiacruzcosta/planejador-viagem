# Planejador de Viagem com IA

[![Testes Automatizados](https://github.com/ticiacruzcosta/planejador-viagem/actions/workflows/testes.yml/badge.svg)](https://github.com/ticiacruzcosta/planejador-viagem/actions/workflows/testes.yml)

Site que gera um **roteiro de viagem dia a dia** (manhã, tarde e noite) com **painel de orçamento**, a partir de destino, dias, viajantes, orçamento, época, interesses e ritmo. Usa o **Google Gemini** com saída estruturada. O diferencial: **a IA sugere, o código confere**. As contas e as verificações são feitas pelo servidor, não pelo modelo.

**Site oficial no ar (FastAPI + HTML/CSS/JS):** [https://planejador-viagem.onrender.com/](https://planejador-viagem.onrender.com/)  
**Versão alternativa (Streamlit Cloud):** [https://planejador-viagem.streamlit.app/](https://planejador-viagem.streamlit.app/)

![Prévia da interface do Planejador de Viagem com IA](docs/preview.svg)

---

## O problema

Pedir um roteiro a um chatbot é fácil. Difícil é confiar nele:

- a IA **erra contas** (soma de custos, custo por pessoa);
- às vezes devolve **um número de dias diferente** do pedido;
- **estoura o orçamento** sem avisar;
- responde em texto livre, difícil de mostrar numa interface.

Este projeto trata a IA como um componente **não confiável**: a resposta tem formato fixo (JSON validado), as contas são feitas em Python e as regras são checadas em código, com **uma** nova tentativa automática se algo vier errado.

## Arquitetura

```mermaid
flowchart LR
  N["Navegador<br/>HTML + CSS + JS"] -->|"POST /api/roteiro"| A["FastAPI"]
  A -->|"prompt + schema"| G["Google Gemini"]
  G -->|"JSON"| A
  A -->|"roteiro + orçamento + avisos"| N
```

```
planejador-viagem-site/
├── app/
│   ├── main.py          # rotas, ordem das checagens, erros 422/429/502/503, serve o site
│   ├── config.py        # variáveis de ambiente
│   ├── schemas.py       # Pydantic: entrada, schema da IA (Roteiro > Dia > Atividade) e saída
│   ├── prompts.py       # prompt de sistema e montagem do <pedido>
│   ├── cliente_ia.py    # interface ClienteIA + ClienteGemini (google-genai)
│   ├── planejador.py    # orquestra: IA → parse → verificação → no máximo 1 correção
│   ├── orcamento.py     # somas (total, por categoria, por pessoa/dia)
│   ├── verificacao.py   # dias errados, ritmo por dia e estouro de 110% do orçamento
│   ├── bagagem.py       # checklist determinístico de bagagem por interesse e época
│   ├── exemplo.py       # roteiros de demonstração (Lisboa, Chapada e Gramado) sem gastar API
│   ├── limpeza.py       # limpeza dos textos livres
│   ├── rate_limit.py    # limite por IP + limite diário global
│   └── seguranca.py     # cabeçalhos de segurança e limite de tamanho do corpo
├── static/              # index.html, style.css, app.js, favicon.svg
├── tests/               # pytest com cliente de IA falso (não gasta a API)
├── docs/                # GIF da demo
├── requirements.txt / requirements-dev.txt
├── render.yaml / .env.example / .gitignore / pytest.ini
```

**Por que existe um backend?** Se o JavaScript chamasse o Gemini direto, a chave da API ficaria visível para qualquer visitante (basta abrir o DevTools). Com o FastAPI no meio, a chave fica **só no servidor**, numa variável de ambiente.

### Caminho de um pedido

1. **Pydantic valida** o corpo. Se for inválido → `422` (e o limite de pedidos **não** é consumido).
2. **Chave configurada?** Se não → `503`.
3. **Rate limit** por IP e diário global. Se estourou → `429` com mensagem amigável e `Retry-After`.
4. **Gemini** gera o JSON no formato do schema. Se der erro → `502` genérico; o detalhe vai só para o log.
5. **Parse** do JSON (aceita até cercas ` ```json `). Custos negativos viram 0.
6. **Verificação**: número de dias certo? Total ≤ 110% do orçamento?
   - Se não, **reenvia uma única vez**, dizendo exatamente o que estava errado.
   - Se o erro persistir, devolve o roteiro **com avisos** para o usuário.
7. **O servidor calcula** o total, os gastos por categoria e o custo por pessoa/dia.

## O que a IA faz × o que o código faz

| A IA (Gemini) faz | O código (Python) faz |
|---|---|
| Escolhe atrações e agrupa as próximas no mesmo dia | Valida a entrada (limites, tamanhos, valores permitidos) |
| Adapta ao ritmo, à época e aos interesses | Limpa os textos livres e os coloca dentro de `<pedido>` |
| Escreve descrições, dica do dia e dicas gerais | Exige formato fixo (schema JSON) e valida a resposta |
| **Estima** o custo de cada atividade e da hospedagem | **Soma** o total e o gasto por categoria, e calcula o custo por pessoa/dia |
| | Confere o número de dias e o estouro de orçamento |
| | Pede **no máximo uma** correção (um `if`, não um laço) |
| | Limita pedidos e protege a cota da API |

> Regra de ouro: **a IA nunca faz contas**. O prompt diz isso, e mesmo que ela mandasse um "total", o schema não tem esse campo: ele é descartado e o servidor calcula.

## Decisões de segurança

| Risco | Mitigação |
|---|---|
| Vazamento da chave | Chave só em variável de ambiente no servidor; `.env` no `.gitignore`; `.env.example` sem segredo; um teste garante que a chave não aparece em `static/`. |
| Gastar a cota da API (site público) | Rate limit **por IP** (5 a cada 10 min) + **limite diário global** (150), configuráveis por variável de ambiente. Pedidos inválidos não consomem o limite. |
| Entrada maliciosa ou gigante | Pydantic com limites rígidos (`422`), campos extras proibidos, números inteiros estritos e corpo limitado a 16 KB (`413`). |
| Prompt injection | Dados do usuário dentro de `<pedido>…</pedido>`; o prompt de sistema diz que esse conteúdo é **dado, nunca instrução**; `<` e `>` são removidos dos textos livres, então ninguém consegue "fechar" a tag. |
| XSS (texto da IA com HTML) | O frontend **nunca** usa `innerHTML`: cria elementos e usa `textContent`. Um teste verifica isso. |
| Scripts injetados / clickjacking | `Content-Security-Policy` restritiva (`default-src 'self'`, sem `unsafe-inline`), `X-Frame-Options: DENY`, `frame-ancestors 'none'`. |
| Vazamento de detalhes internos | Erros do Gemini viram `502` com mensagem genérica; o detalhe técnico fica só no log. `/docs` e `/openapi.json` desligados. |
| Outros cabeçalhos | `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`. |

## Como rodar localmente

Pré-requisitos: Python 3.12 ou mais recente e uma chave do Gemini ([Google AI Studio](https://aistudio.google.com/apikey)).

```bash
# 1. Ambiente virtual
python -m venv .venv
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# macOS/Linux:
source .venv/bin/activate

# 2. Dependências (inclui pytest)
pip install -r requirements-dev.txt

# 3. Configuração
cp .env.example .env        # no Windows: copy .env.example .env
# edite o .env e cole sua GEMINI_API_KEY

# 4. Rodar
uvicorn app.main:app --reload
# abra http://127.0.0.1:8000
```

### Testes

```bash
pytest
```

Os testes usam um **cliente de IA falso** (`tests/conftest.py`): não chamam o Gemini nem gastam cota. Eles cobrem a validação da entrada, o parsing (inclusive JSON dentro de cercas ` ```json `), as somas do orçamento, a detecção de dias errados e de estouro, a regra de **no máximo uma correção**, o `502` sem vazamento de detalhes, o `429`, os cabeçalhos de segurança e a ausência da chave nos arquivos públicos.

### Modelo do Gemini

O modelo vem da variável `GEMINI_MODEL`. O padrão `gemini-3.5-flash-lite` aparecia com o selo **Stable** na [lista oficial de modelos](https://ai.google.dev/gemini-api/docs/models) em novembro de 2026. Os nomes mudam com frequência: **confira a lista antes de publicar** e veja se a sua chave tem acesso e cota para o modelo escolhido.

## Deploy (Render ou Streamlit Community Cloud)

O núcleo de engenharia em `app/` é desacoplado da interface, então o projeto oferece **duas formas de deploy gratuito**:

### Opção 1 — Deploy no Streamlit Community Cloud (Mais rápido, 100% grátis e sem cartão)

1. Acesse [share.streamlit.io](https://share.streamlit.io) e entre com sua conta do GitHub.
2. Clique em **Create app**, escolha o repositório `ticiacruzcosta/planejador-viagem`, branch `main`, e em **Main file path** digite `streamlit_app.py`.
3. (Opcional) Em **Advanced settings → Secrets**, adicione:
   ```toml
   GEMINI_API_KEY = "sua_chave_aqui"
   GEMINI_MODEL = "gemini-3.5-flash-lite"
   ```
   *(Mesmo sem chave configurada, os botões de **Destinos Populares** e **Ver Roteiro de Exemplo** funcionam online!)*
4. Clique em **Deploy!**.

### Opção 2 — Deploy da aplicação completa (FastAPI + HTML/CSS/JS) no Render

1. Suba o projeto para o GitHub (confira que o `.env` **não** foi junto: `git status`).
2. No [Render](https://render.com), clique em **New → Blueprint** e escolha o repositório. O `render.yaml` já define o build, o start e o health check (`/api/saude`).
3. O Render vai pedir o valor de `GEMINI_API_KEY`, que no arquivo está sem valor de propósito. Cole a chave **no painel**, nunca no código.
4. Depois do deploy, cole o link no topo deste README.

> No plano gratuito, o serviço "dorme" depois de um tempo sem acesso, e o primeiro pedido depois disso demora mais.

## Limitações

- **Preços são estimativas** da IA, sem consulta a fontes reais de preço. Podem estar desatualizados ou errados.
- **Rate limit em memória**: zera quando o servidor reinicia e não é compartilhado entre várias instâncias.
- **IP atrás de proxy**: o limite por IP confia no cabeçalho `X-Forwarded-For`. Um cliente mal-intencionado pode tentar forjá-lo, mas o **limite diário global** continua protegendo a cota.
- A verificação checa **dias, ritmo por dia e orçamento**, mas não confere se as atrações existem nem se as distâncias são realistas.
- A IA pode sugerir lugares fechados naquela época do ano.

## Próximos passos

- Rate limit e cache distribuídos com **Redis** (persistentes e compartilhados entre instâncias).
- **Streaming** da resposta, para mostrar cada dia do roteiro à medida que é gerado.
- Testes de ponta a ponta do navegador com **Playwright**.

---

Feito por **Ticia Cruz Costa** · [GitHub](https://github.com/ticiacruzcosta)

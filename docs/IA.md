# A parte com IA

O cliente pode escrever do jeito dele, e o bot entende. Quem calcula preço, total e horário continua sendo o código.

## A ideia em uma frase

**A IA entende, o código responde.**

```
mensagem ─► regras fixas ─► entendeu? ── sim ──► responde          (sem custo de IA)
                               │
                              não
                               ▼
                    a IA lê a frase e devolve só os dados:
                    {"acao":"pedido","itens":[{"id":"PAO01","qtd":6}],"dia":"amanhã"}
                               │
                               ▼
              o código confere, busca o preço, soma e responde
```

A tabela de preços não vai para a IA, e ela não escreve valores. Se ela citar um produto que não existe, o código descarta. Só o cliente envia o pedido, com o botão ou um "sim" no resumo, e uma pessoa da equipe confirma no fim.

## Por que não uma IA que conversa livre

Testamos os dois jeitos com o mesmo modelo local (`qwen3.5:9b`). O teste do agente livre foi pequeno, com 8 frases.

| | A IA entende, o código responde | Agente livre com ferramentas |
|---|---|---|
| Chamadas por mensagem | 1 | 1,9 |
| Tempo por mensagem | cerca de 1 s | cerca de 2 s |
| Quem escreve o preço | o código | a IA (omitiu "por quilo" num bolo de R$ 75) |

A IA só escreve frase própria em cumprimentos e comentários. Mesmo aí, frases com número, promessa ou link são descartadas.

## Ligar em qualquer serviço

```powershell
.\scripts\conectar-ia.ps1
```

Ele pergunta o serviço, o modelo e a chave, testa com um pedido de mentira e só então liga. A chave fica no `.env`, fora do Git. No servidor: `./scripts/vps.sh ia`.

| Serviço | Observação |
|---|---|
| Ollama | Roda no próprio PC, de graça. Bom para testar. A primeira pergunta demora, porque o modelo está carregando |
| OpenRouter | Uma chave só para vários modelos |
| Gemini, OpenAI, Claude | Direto com cada empresa. A Anthropic indica esse endereço compatível do Claude para testes; em produção, use o Claude pelo OpenRouter |
| Outro | Qualquer endereço compatível com a API da OpenAI (`/chat/completions`) |

Só o Ollama foi testado conversando. Nos outros, conferimos o endereço e a mensagem de chave errada.

Para voltar ao bot sem IA: `.\scripts\conectar-ia.ps1 -Desligar`.

## Como o custo fica baixo

1. **Botões, "oi", "obrigado" e pedidos simples não usam IA.** `2 baguete, 1 café` é lido pelas regras.
2. **Uma chamada por mensagem**, com resposta curta (cerca de 30 tokens).
3. **Pergunta igual não paga de novo.** "Que horas fecha?" fica guardada por 7 dias. Só vale para perguntas que não dependem da conversa.
4. **A parte que não muda vem primeiro** no texto enviado. Muitos serviços cobram menos por esse trecho repetido.
5. **Histórico de 6 mensagens**, e no máximo 60 produtos por pergunta.

E os limites, no `.env`:

| Limite | Padrão | Ao chegar nele |
|---|---|---|
| `AI_MAX_MSGS_POR_NUMERO_DIA` | 30 | Aquele cliente segue pelo menu |
| `AI_TETO_MENSAL_TOKENS` | 5 milhões | A equipe é avisada em 80%; no teto, todos seguem pelo menu |
| `LLM_ESPERA_SEGUNDOS` | 45 | O cliente recebe o menu |

Depois de 3 falhas seguidas, o bot para de chamar a IA por 2 minutos. Ele **nunca deixa de atender**: sem IA, volta a ser o bot de menu.

Cada chamada usa cerca de 1.500 tokens nos dados de exemplo, então o teto padrão dá umas 3.300 chamadas por mês. Para estimar: `chamadas × 1.500 ÷ 1.000.000 × preço por milhão`. Com o preço em `AI_PRECO_...`, o resumo do dia mostra a estimativa. Ponha também um limite de gasto na conta do serviço.

## Tempo de resposta

A resposta leva de 1 a 2 segundos, e a IA é cerca de 1 deles. Duas esperas podem aparecer:

- **Ollama parado**: a primeira pergunta leva uns 25 segundos, para carregar o modelo. Ele fica carregado por 30 minutos depois da última pergunta e, enquanto isso, ocupa a memória da placa de vídeo. APIs pagas não têm essa espera.
- **Planilha do Google**: cada aba leva quase 2 segundos. O bot guarda uma cópia por 5 minutos e só lê de novo depois disso, ou ao enviar o pedido.

## Alergia

O bot mostra só o que está no cadastro e oferece uma pessoa da equipe. Ele nunca diz que algo "pode comer".

## A prova

```powershell
.\scripts\avaliar-ia.ps1
```

Roda 64 conversas de teste (`tests/conversas-ia/`) e mostra o placar. A meta é 90% de acerto e **zero erro grave** (preço, total, alergia ou pedido enviado sem confirmação). Com o `qwen3.5:9b`, o placar está em 64 de 64. Os erros achados no caminho foram corrigidos com essas mesmas conversas, então espere menos com clientes de verdade.

Rode de novo sempre que mudar o modelo ou as instruções (`config/ia/atendente.md`). Com IA paga, a prova gasta uns 100 mil tokens.

## Privacidade

- Com o Ollama, nada sai do computador. Com um serviço pago, a mensagem e as últimas 6 da conversa vão para ele, inclusive um endereço que o cliente tenha escrito. O telefone não vai. Avise o dono do negócio.
- Prefira serviços que não guardam os dados, e evite modelos gratuitos em produção.
- O que foi enviado e respondido fica na tabela `uso_ia`, para achar erros. O texto é apagado sozinho depois do prazo, e o `apagar-cliente` também limpa.

## O que ela ainda não faz

- **Áudio e foto**: o bot pede para escrever. Transcrever áudio é possível, mas é uma cobrança a mais por minuto.
- **RAG** (busca em textos longos): não foi preciso, porque as respostas do negócio cabem na pergunta. Vale a pena se o cliente tiver manuais ou muitas páginas de regras.

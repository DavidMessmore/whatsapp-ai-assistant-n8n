# Atendente de WhatsApp com IA

[English](README.md) | **Português**

[![n8n](https://img.shields.io/badge/n8n-workflows-EA4B71?logo=n8n&logoColor=white)](https://n8n.io)
[![IA: Ollama ou API compatível com OpenAI](https://img.shields.io/badge/IA-Ollama%20ou%20API%20compat%C3%ADvel%20com%20OpenAI-5b2a9d)](docs/IA.md)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-banco-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](LICENSE)

**O cliente escreve do jeito dele no WhatsApp, e o bot anota o pedido, a reserva ou o agendamento.** Feito para pequenos negócios, como padaria, restaurante e salão. A IA entende a mensagem, o código calcula o preço, e uma pessoa sempre dá a palavra final.

![Quatro passos: o cliente escreve "me vê 6 pães de queijo e 2 baguetes, vou buscar amanhã às 8", a IA separa os itens e o horário, o código calcula R$ 46,00, e uma pessoa da equipe aceita ou recusa](docs/imagens/fluxo-ia.svg)

<sub>Negócios, clientes e preços são fictícios.</sub>

## O problema

Pequenos negócios recebem pedidos pelo WhatsApp o dia todo, e alguém precisa parar para responder. Um bot só de menu não entende quem escreve do jeito que fala. Uma IA solta entende, mas pode inventar um preço ou prometer o que não existe.

Este projeto fica com a parte boa dos dois.

## O que ele faz

| O cliente escreve | O bot faz |
|---|---|
| "me vê meia dúzia de pão de queijo pra amanhã 8h" | Monta o pedido e mostra o total antes de enviar |
| "na verdade são 5" | Corrige a quantidade |
| "mesa pra 4 no sábado, 8 da noite" | Confere se há vaga e prepara a reserva |
| "tem horário pra manicure na quinta?" | Mostra os horários livres |
| "o brigadeiro tem leite?" | Mostra o produto com o aviso de alergia do cadastro |
| "quero falar com alguém" | Chama a equipe, que responde pelo mesmo número |

A equipe recebe cada pedido por e-mail ou Slack, com um link para aceitar ou recusar.

## Como funciona

**A IA entende, o código responde.** Ela só transforma a frase em dados. Quem busca o preço, soma e escreve a resposta é o código.

```mermaid
flowchart LR
    A[Mensagem do cliente] --> B{As regras<br/>entendem?}
    B -- "sim: sem custo de IA" --> E[O código busca preços<br/>e horários e responde]
    B -- não --> C[A IA transforma<br/>a frase em dados]
    C --> D[O código confere<br/>o que a IA leu]
    D --> E
    E --> F[Cliente confere<br/>e envia]
    F --> G[Uma pessoa aceita<br/>ou recusa]
```

São 7 workflows (é assim que o n8n chama cada automação):

| Workflow | O que faz |
|---|---|
| `whatsapp-entrada` | Recebe as mensagens do WhatsApp |
| `simulador` | Uma tela de chat para testar sem WhatsApp |
| `atender-mensagem` | Decide o que responder |
| `agente-ia` | Pergunta à IA quando as regras não entendem |
| `dados` | Lê produtos e horários, e grava os pedidos |
| `enviar` | Manda a resposta ao cliente e o aviso à equipe |
| `equipe` | Aceitar/Recusar, conversa com o cliente, painel e resumo do dia |

Para ver por dentro, siga uma mensagem do começo ao fim em [COMO-FUNCIONA.md](docs/COMO-FUNCIONA.md).

## Decisões do projeto

- **A IA não escreve preço.** Produto que não existe é descartado, e a IA nunca envia o pedido: só o cliente envia, depois de ver o resumo.
- **IA só quando precisa.** Botões, cumprimentos e pedidos simples não gastam nada. O resto usa no máximo uma chamada por mensagem, e pergunta igual não paga de novo.
- **Gasto com limite.** Há um limite por cliente por dia e um teto por mês.
- **Se a IA cair, o bot continua.** Sem resposta da IA, o cliente recebe o menu.
- **Qualquer IA.** Troca de modelo pela configuração: Ollama no próprio PC, OpenRouter, Gemini, OpenAI ou outra API compatível.

## Dá para mudar?

**Só na configuração:** nome, textos, horários, taxas de entrega, o modelo de IA, e quais funções ficam ligadas. Os produtos ficam numa planilha do Google ou no banco de dados.

**Mexendo no n8n:** trocar peças que não vêm prontas, como avisar o dono pelo Telegram. Veja em [PERSONALIZAR.md](docs/PERSONALIZAR.md).

## Testar no seu PC

Não precisa de conta na Meta nem de IA paga. Você precisa de:

- Windows, com o [Docker Desktop](https://www.docker.com/products/docker-desktop/) aberto
- [Ollama](https://ollama.com) com um modelo. Nos testes, o `qwen3.5:9b` usou uns 6 GB da placa de vídeo: `ollama pull qwen3.5:9b`

**1.** No PowerShell, na pasta do projeto:

```powershell
.\scripts\criar-env.ps1          # cria as senhas (só na primeira vez)
.\scripts\subir.ps1              # liga tudo
.\scripts\importar-catalogo.ps1  # coloca os dados de exemplo
```

**2.** Abra <http://localhost:5680> e crie a conta do n8n, que existe só no seu PC.

**3.** Instale os workflows e ligue a IA:

```powershell
.\scripts\n8n-import.ps1
.\scripts\conectar-ia.ps1 -Servico ollama -Modelo qwen3.5:9b
```

**4.** Abra as duas páginas:

- **[Simulador](http://localhost:5680/webhook/simulador)**: escreva como se fosse o cliente.
- **[Painel](http://localhost:5680/webhook/painel)**: aceite ou recuse, como se fosse o dono.

A primeira resposta da IA pode levar de 25 a 40 segundos, porque o Ollama está carregando o modelo. Depois, costuma levar de 1 a 2.

Para usar outra IA, rode `.\scripts\conectar-ia.ps1`: ele pergunta o serviço, o modelo e a chave, e testa antes de ligar. Para ver o restaurante ou o salão (isto troca os dados do banco): `.\scripts\trocar-perfil.ps1 restaurante -ComExemplo`. Para desligar: `.\scripts\parar.ps1`.

## Como foi testado

Os testes foram **locais, no Docker, sem nenhuma conta comercial**:

- **64 conversas de teste com uma IA de verdade** (`qwen3.5:9b`, no Ollama): todas certas, com zero erro de preço, total, alergia ou pedido enviado sem confirmação. Os erros achados no caminho foram corrigidos com essas mesmas conversas, então espere menos com clientes reais.
- **135 testes automáticos** das regras, mais os do banco de dados: pedido repetido, última vaga e limites da IA.
- **Falhas provocadas de propósito:** IA fora do ar, limites estourados, banco, e-mail e WhatsApp caindo no meio de um pedido.
- **Google Sheets** com uma planilha real. WhatsApp e e-mail foram simulados.

**Ainda não foi testado** com uma conta real do WhatsApp, com uma API de IA paga nem em um servidor de verdade.

## Segurança

- Senhas e chaves ficam só no `.env`, que não vai para o Git.
- Usa só a API oficial do WhatsApp, e recusa mensagem sem a assinatura da Meta.
- O editor do n8n, o painel e o simulador não ficam abertos na internet.
- Com o Ollama, as mensagens não saem do computador para a IA. Com uma API paga, elas vão para esse serviço.
- Há um comando para apagar os dados de um cliente que pedir (LGPD).

## Pastas

| Pasta | O que tem |
|---|---|
| `n8n/workflows/` | Os 7 workflows |
| `n8n/code/` | As regras do bot, com testes |
| `config/` | As instruções da IA e os dados de cada negócio |
| `tests/conversas-ia/` | As conversas usadas para avaliar a IA |
| `scripts/` | Os comandos de instalar, ligar e testar |
| `docs/` | Os guias |

## Guias

| Guia | Para quê |
|---|---|
| [IA.md](docs/IA.md) | Como a IA é usada, custos e limites |
| [COMO-FUNCIONA.md](docs/COMO-FUNCIONA.md) | Entender os workflows |
| [PERSONALIZAR.md](docs/PERSONALIZAR.md) | Adaptar para outro negócio |
| [CONECTAR.md](docs/CONECTAR.md) | Ligar a planilha, o WhatsApp e os avisos |
| [IMPLANTACAO.md](docs/IMPLANTACAO.md) | Instalar no servidor |
| [REFERENCIA.md](docs/REFERENCIA.md) | Comandos, regras e problemas comuns |

## O que ainda pode melhorar

- **Áudio e foto:** hoje o bot pede para o cliente escrever.
- **Comparar modelos pagos:** acerto, preço e tempo de cada um.
- **Pedido esquecido:** se a equipe não responde, falta um lembrete e um prazo para liberar a vaga.
- **Link do painel:** o link do resumo do dia só abre no PC. No servidor, ele dá erro.
- **Teste real:** usar com uma conta do WhatsApp e em um servidor de verdade.

Existe também a [versão sem IA](https://github.com/DavidMessmore/atendimento-whatsapp-n8n), só com menus, que foi a base deste projeto.

## Licença

[MIT](LICENSE): pode usar, mudar e compartilhar, desde que mantenha o aviso de autoria.

Feito por **David** · AI Automation Engineer (n8n · agentes de IA) · [LinkedIn](https://www.linkedin.com/in/david-messmore/)

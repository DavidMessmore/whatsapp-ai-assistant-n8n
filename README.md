# WhatsApp AI Assistant for Small Businesses

**English** | [Português](README.pt-BR.md)

[![n8n](https://img.shields.io/badge/n8n-workflows-EA4B71?logo=n8n&logoColor=white)](https://n8n.io)
[![AI: Ollama or any OpenAI-compatible API](https://img.shields.io/badge/AI-Ollama%20or%20any%20OpenAI--compatible%20API-5b2a9d)](docs/IA.md)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-database-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Customers write on WhatsApp in their own words, and the bot takes the order, table booking or appointment.** Made for small businesses such as bakeries, restaurants and salons. The AI understands the message, the code calculates the price, and a person always has the final say.

![Four steps: the customer writes "can I get 6 cheese breads and 2 baguettes, picking up tomorrow at 8 am", the AI picks out the items and the time, the code calculates R$ 46.00, and a person on the team accepts or declines](docs/imagens/fluxo-ia-en.svg)

<sub>Businesses, customers and prices are fictional. The bot itself, the code comments and the detailed guides are in Portuguese, because the project was made for Brazilian businesses.</sub>

## The problem

Small businesses get orders on WhatsApp all day, and someone has to stop and answer. A menu-only bot doesn't understand people who write the way they talk. An AI on its own does, but it can invent a price or promise something that doesn't exist.

This project keeps the good part of both.

## What it does

| The customer writes | The bot |
|---|---|
| "half a dozen cheese breads for tomorrow 8 am" | Builds the order and shows the total before sending |
| "actually, make it 5" | Corrects the quantity |
| "table for 4 on Saturday, 8 pm" | Checks for free seats and prepares the booking |
| "any time for a manicure on Thursday?" | Shows the free times |
| "does the brigadeiro have milk in it?" | Shows the product with its registered allergy note |
| "I want to talk to someone" | Calls the team, who reply from the same number |

The team gets each request by email or Slack, with a link to accept or decline it.

## How it works

**The AI understands, the code answers.** The AI only turns the sentence into data. The code looks up the price, adds it up and writes the reply.

```mermaid
flowchart LR
    A[Customer message] --> B{Do the rules<br/>understand it?}
    B -- "yes: no AI cost" --> E[Code looks up prices<br/>and times, and replies]
    B -- no --> C[AI turns the<br/>sentence into data]
    C --> D[Code checks what<br/>the AI read]
    D --> E
    E --> F[Customer reviews<br/>and sends]
    F --> G[A person accepts<br/>or declines]
```

There are 7 workflows (n8n's name for each automation):

| Workflow | What it does |
|---|---|
| `whatsapp-entrada` | Receives the WhatsApp messages |
| `simulador` | A chat screen for testing without WhatsApp |
| `atender-mensagem` | Decides what to reply |
| `agente-ia` | Asks the AI when the rules don't understand |
| `dados` | Reads products and times, and saves the requests |
| `enviar` | Sends the reply to the customer and the notice to the team |
| `equipe` | Accept/Decline, chat with the customer, dashboard and daily summary |

To see the inside, follow one message from start to finish in [COMO-FUNCIONA.md](docs/COMO-FUNCIONA.md).

## Design decisions

- **The AI doesn't write prices.** Products that don't exist are discarded, and the AI never sends an order: only the customer does, after seeing the summary.
- **AI only when needed.** Buttons, greetings and simple orders cost nothing. Everything else uses at most one call per message, and a repeated question isn't paid for twice.
- **Spending has a limit.** There is a daily limit per customer and a monthly cap.
- **If the AI goes down, the bot keeps working.** With no answer from the AI, the customer gets the menu.
- **Any AI.** The model is a setting: Ollama on your own PC, OpenRouter, Gemini, OpenAI or another compatible API.

## Can it be changed?

**In the settings only:** name, texts, opening hours, delivery fees, the AI model, and which features are on. Products live in a Google Sheet or in the database.

**By editing n8n:** swap in parts that are not included, such as notifying the owner on Telegram. See [PERSONALIZAR.md](docs/PERSONALIZAR.md).

## Try it on your PC

You don't need a Meta account or a paid AI. You need:

- Windows, with [Docker Desktop](https://www.docker.com/products/docker-desktop/) open
- [Ollama](https://ollama.com) with a model. In the tests, `qwen3.5:9b` used about 6 GB of graphics memory: `ollama pull qwen3.5:9b`

**1.** In PowerShell, in the project folder:

```powershell
.\scripts\criar-env.ps1          # creates the passwords (first time only)
.\scripts\subir.ps1              # starts everything
.\scripts\importar-catalogo.ps1  # loads the sample data
```

**2.** Open <http://localhost:5680> and create the n8n account, which exists only on your PC.

**3.** Install the workflows and connect the AI:

```powershell
.\scripts\n8n-import.ps1
.\scripts\conectar-ia.ps1 -Servico ollama -Modelo qwen3.5:9b
```

**4.** Open the two pages:

- **[Simulator](http://localhost:5680/webhook/simulador)**: write as the customer.
- **[Dashboard](http://localhost:5680/webhook/painel)**: accept or decline, as the owner.

The first AI reply can take 25 to 40 seconds, because Ollama is loading the model. After that, it usually takes 1 to 2.

To use another AI, run `.\scripts\conectar-ia.ps1`: it asks for the service, the model and the key, and tests them before switching on. To see the restaurant or the salon (`salao`), run `.\scripts\trocar-perfil.ps1 restaurante -ComExemplo`, which replaces the data in the database. To stop: `.\scripts\parar.ps1`.

## How it was tested

The tests were **local, in Docker, with no business account**:

- **64 test conversations with a real AI** (`qwen3.5:9b`, on Ollama): all correct, with zero errors in price, total, allergy or orders sent without confirmation. Mistakes found along the way were fixed using these same conversations, so expect less with real customers.
- **135 automated tests** of the rules, plus the database ones: repeated order, last free slot and AI limits.
- **Failures caused on purpose:** AI offline, limits reached, and the database, email and WhatsApp going down in the middle of an order.
- **Google Sheets** with a real spreadsheet. WhatsApp and email were simulated.

**Not yet tested** with a real WhatsApp account, a paid AI API or a real server.

## Security

- Passwords and keys stay only in the `.env` file, which does not go to Git.
- It uses only the official WhatsApp API, and refuses messages without Meta's signature.
- The n8n editor, the dashboard and the simulator are not open to the internet.
- With Ollama, messages don't leave the computer to reach the AI. With a paid API, they go to that service.
- There is a command to delete a customer's data on request (LGPD, Brazil's data protection law).

## Folders

| Folder | What is in it |
|---|---|
| `n8n/workflows/` | The 7 workflows |
| `n8n/code/` | The bot's rules, with tests |
| `config/` | The AI instructions and each business's settings |
| `tests/conversas-ia/` | The conversations used to evaluate the AI |
| `scripts/` | The commands to install, start and test |
| `docs/` | The guides |

## Guides

In Portuguese:

| Guide | What for |
|---|---|
| [IA.md](docs/IA.md) | How the AI is used, costs and limits |
| [COMO-FUNCIONA.md](docs/COMO-FUNCIONA.md) | Understand the workflows |
| [PERSONALIZAR.md](docs/PERSONALIZAR.md) | Adapt it to another business |
| [CONECTAR.md](docs/CONECTAR.md) | Connect the spreadsheet, WhatsApp and the notices |
| [IMPLANTACAO.md](docs/IMPLANTACAO.md) | Install it on a server |
| [REFERENCIA.md](docs/REFERENCIA.md) | Commands, rules and common problems |

## What can still improve

- **Voice messages and photos:** for now, the bot asks the customer to write.
- **Comparing paid models:** accuracy, price and speed of each one.
- **Forgotten order:** if the team doesn't answer, it still needs a reminder and a deadline that frees the slot.
- **Dashboard link:** the link in the daily summary only opens on the PC. On the server, it gives an error.
- **Real test:** use it with a WhatsApp account and on a real server.

There is also a [version without AI](https://github.com/DavidMessmore/atendimento-whatsapp-n8n), with menus only, which was the base for this project.

## License

[MIT](LICENSE): you can use, change and share it, as long as you keep the copyright notice.

Made by **David** · AI Automation Engineer (n8n · AI agents) · [LinkedIn](https://www.linkedin.com/in/david-messmore/)

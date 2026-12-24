// A parte da IA: monta a pergunta ao modelo e confere o que ele devolve.
//
// A IA só ENTENDE a mensagem. Ela devolve um JSON pequeno ("quer 6 do produto
// PAO02, para amanhã às 17h") e o motor.js faz o resto: preço, total, horário
// e a resposta. Ela nem recebe os preços, então não tem como errar um.
//
// ECONOMIA: é UMA chamada por mensagem, com resposta curta, e só acontece
// quando as regras fixas não entenderam. As instruções e os dados do negócio
// vêm sempre primeiro e iguais: os provedores cobram menos pelo começo repetido.
const { normalizar, servicosDaAgenda } = require('./calculos.js'); // @so-testes
const { palavras } = require('./leitura.js'); // @so-testes

const ACOES_DA_IA = ['pedido', 'reserva', 'agendamento', 'produto', 'duvida', 'cardapio', 'carrinho', 'cancelar', 'atendente', 'conversa', 'fora', 'nao_sei'];

// ---------- A pergunta ----------

function dadosDoNegocio({ negocio, catalogo, respostas, agenda }) {
  const modos = negocio.modos ?? [];
  const mesa = modos.includes('reserva') ? normalizar(negocio.reserva?.servico ?? 'Mesa') : null;
  const servicos = servicosDaAgenda(agenda).filter((servico) => normalizar(servico) !== mesa);
  const bairros = Object.keys(negocio.entrega?.taxa_por_bairro ?? {});
  return [
    `NEGÓCIO: ${negocio.nome} (${negocio.ramo}). Aceita por aqui: ${modos.join(', ') || 'só dúvidas'}.`,
    catalogo.length > 0 && `PRODUTOS (código: nome; detalhes):\n${catalogo.map(({ id, nome, categoria, descricao }) => `${id}: ${nome}; ${[categoria, descricao].filter(Boolean).join(', ')}`).join('\n')}`,
    modos.includes('agendamento') && servicos.length > 0 && `SERVIÇOS: ${servicos.join(', ')}`,
    bairros.length > 0 && `BAIRROS: ${bairros.join(', ')}`,
    respostas.length > 0 && `DÚVIDAS (título: resposta):\n${respostas.map(({ pergunta_curta, resposta }) => `${pergunta_curta}: ${resposta}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}

function situacao({ carrinho = {}, catalogo }) {
  const itens = (carrinho.itens ?? []).map(({ id, qtd }) => `${qtd}x ${catalogo.find((item) => item.id === id)?.nome ?? id}`);
  const r = carrinho.reserva;
  return [
    itens.length > 0 && `Carrinho: ${itens.join(', ')}.`,
    r && `Fazendo ${r.tipo}: ${[r.servico, r.pessoas && `${r.pessoas} pessoas`, r.quando ?? r.dia].filter(Boolean).join(', ') || 'começando'}.`,
  ].filter(Boolean).join(' ');
}

const QUEM = { cliente: 'Cliente', bot: 'Atendimento', equipe: 'Atendimento' };

// Respostas do bot são longas (listas, resumos): só o começo já dá o contexto
function conversaAnterior(historico) {
  return historico.map(({ de, texto }) => `${QUEM[de] ?? de}: ${String(texto ?? '').replace(/\s+/g, ' ').slice(0, 220)}`).join('\n');
}

// O formato da resposta. Com ele, o modelo não consegue citar produto que não existe.
function formato({ negocio, catalogo, respostas }) {
  const modos = negocio.modos ?? [];
  const serve = { pedido: modos.includes('pedido'), reserva: modos.includes('reserva'), agendamento: modos.includes('agendamento'), produto: catalogo.length > 0, cardapio: catalogo.length > 0, duvida: respostas.length > 0 };
  const texto = { type: 'string' };
  const id = catalogo.length > 0 ? { type: 'string', enum: catalogo.map((item) => item.id) } : texto;
  return {
    type: 'object',
    properties: {
      acao: { type: 'string', enum: ACOES_DA_IA.filter((acao) => serve[acao] ?? true) },
      itens: { type: 'array', maxItems: 20, items: { type: 'object', properties: { id, qtd: { type: 'integer' }, op: { type: 'string', enum: ['somar', 'trocar', 'tirar'] } }, required: ['id'] } },
      produtos: { type: 'array', maxItems: 10, items: id },
      faltou: { type: 'array', maxItems: 5, items: texto },
      duvida: respostas.length > 0 ? { type: 'string', enum: respostas.map(({ pergunta_curta }) => pergunta_curta) } : texto,
      entrega: { type: 'string', enum: ['entrega', 'retirada'] },
      bairro: texto,
      endereco: texto,
      dia: texto,
      hora: texto,
      nome: texto,
      pessoas: { type: 'integer' },
      servico: texto,
      texto,
    },
    required: ['acao'],
  };
}

// Catálogo grande: manda só os produtos que têm a ver com a conversa. Fica
// barato e cabe no modelo. (É a parte útil de um RAG, sem precisar de um.)
const MAXIMO_DE_PRODUTOS = 60;
function produtosParaIA(catalogo, falado) {
  if (catalogo.length <= MAXIMO_DE_PRODUTOS) return catalogo;
  const ditas = palavras(falado).filter((palavra) => palavra.length > 2);
  const pontos = (item) => {
    const doItem = palavras([item.nome, item.categoria, item.descricao].join(' '));
    // "pao" também acha "paozinho", e "coxina" acha "coxinha" pelo começo
    return ditas.filter((dita) => doItem.some((palavra) => palavra.startsWith(dita.slice(0, 4)))).length;
  };
  const melhores = new Set([...catalogo].map((item) => [item, pontos(item)]).sort((a, b) => b[1] - a[1]).slice(0, MAXIMO_DE_PRODUTOS).map(([item]) => item));
  return catalogo.filter((item) => melhores.has(item)); // na ordem de sempre
}

// "parametros" vem do .env (LLM_PARAMETROS): o que só um provedor usa. Um valor
// nulo tira o campo, para os que não o aceitam.
function perguntaParaIA({ instrucoes, negocio, catalogo: todos, respostas, agenda = [], historico = [], carrinho, texto, modelo, maximo = 300, parametros = {} }) {
  const noCarrinho = (carrinho?.itens ?? []).map(({ id }) => id);
  const escolhidos = produtosParaIA(todos, [texto, ...historico.map((m) => String(m.texto ?? '').slice(0, 220))].join(' '));
  const catalogo = todos.filter((item) => escolhidos.includes(item) || noCarrinho.includes(item.id));
  const partes = [
    historico.length > 0 && `CONVERSA:\n${conversaAnterior(historico)}`,
    situacao({ carrinho: carrinho ?? {}, catalogo }),
    `MENSAGEM DO CLIENTE:\n${String(texto).slice(0, 600)}`,
  ];
  const corpo = {
    model: modelo,
    messages: [
      { role: 'system', content: `${instrucoes.trim()}\n\n${dadosDoNegocio({ negocio, catalogo, respostas, agenda })}` },
      { role: 'user', content: partes.filter(Boolean).join('\n\n') },
    ],
    temperature: 0,
    max_tokens: maximo,
    response_format: { type: 'json_schema', json_schema: { name: 'leitura', schema: formato({ negocio, catalogo, respostas }) } },
    ...parametros,
  };
  return Object.fromEntries(Object.entries(corpo).filter(([, valor]) => valor !== null));
}

// ---------- A resposta ----------

// Frase livre da IA só passa se não afirmar nada que o cliente possa cobrar
const AFIRMA = /\d|R\$|https?:|www\.|\b(gratis|gratuit|desconto|promoc|brinde|garant|confirmad|reservad|agendad|enviad|temos|vendemos|entregamos|aceitamos|fazemos|preco|custa|reais|gluten|lactose|alerg|sem acucar|vegan)/i;

function fraseSegura(frase) {
  const limpa = String(frase ?? '').replace(/\s+/g, ' ').trim();
  return limpa && limpa.length <= 220 && !AFIRMA.test(normalizar(limpa)) && !AFIRMA.test(limpa) ? limpa : '';
}

const curto = (valor, maximo) => (typeof valor === 'string' && valor.trim() && valor.trim().length <= maximo ? valor.trim() : undefined);

// Fala de alergia ou ingrediente: tratado à parte, sem depender da IA perceber
const FALA_DE_ALERGIA = /alerg|gluten|lactose|celiac|intoleran|vegan|vegetarian|amendoim|castanha|diabet|sem (leite|ovo|acucar|trigo)/;
const falaDeAlergia = (texto) => FALA_DE_ALERGIA.test(normalizar(texto));

// ---------- Conferências: erros comuns dos modelos, corrigidos por regra ----------

const CORRIGE = /\b(na verdade|alias|corrig\w*|em vez|ao inves|muda\w*|troca\w*|so quero|quero so|deixa so|melhor|prefiro)\b/;
const PEDE_DE_NOVO = /\b(mais|outr[ao]s?|mesm[ao]s?|ess[ea]s?|dess[ea]s?|isso|repete|dobr[ao])\b/;

const POR_EXTENSO = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12, vinte: 20 };

// O único número da mensagem, se houver só um: a IA às vezes o esquece
function unicoNumero(simples) {
  const numeros = simples.replace(/meia duzia/g, '6').replace(/uma duzia/g, '12').match(/\d+|[a-z]+/g)
    ?.map((palavra) => POR_EXTENSO[palavra] ?? Number(palavra)).filter((n) => n >= 1 && n <= 999) ?? [];
  return numeros.length === 1 ? numeros[0] : undefined;
}

// "bolo de aniversário" existe com esse nome inteiro, e a IA pegou "bolo de
// cenoura": vale o que o cliente escreveu
function peloNomeInteiro(id, { catalogo, texto }) {
  const ditas = palavras(texto);
  const inteiro = (item) => palavras(item.nome).every((palavra) => ditas.includes(palavra));
  const escolhido = catalogo.find((item) => item.id === id);
  if (inteiro(escolhido)) return id;
  const certos = catalogo.filter((item) => inteiro(item) && palavras(item.nome).some((palavra) => palavras(escolhido.nome).includes(palavra)));
  return certos.length === 1 ? certos[0].id : id;
}

function conferirItens(lidos, { carrinho, catalogo, texto }) {
  const itens = lidos.length === 1 && lidos[0].op !== 'tirar' ? [{ ...lidos[0], qtd: lidos[0].qtd ?? unicoNumero(normalizar(texto)) }] : lidos;
  const simples = normalizar(texto);
  const ditas = palavras(texto);
  return itens.flatMap((item) => {
    if (item.op !== 'somar' || !(carrinho?.itens ?? []).some(({ id }) => id === item.id)) return [item];
    // Já está no carrinho. Se o cliente não falou dele, a IA só repetiu o carrinho
    const nome = catalogo.find(({ id }) => id === item.id).nome;
    if (!palavras(nome).some((palavra) => ditas.includes(palavra)) && !PEDE_DE_NOVO.test(simples)) return [];
    return [{ ...item, op: CORRIGE.test(simples) && !/\bmais\b/.test(simples) ? 'trocar' : 'somar' }];
  });
}

// "quanto custa o bolo?" com dois bolos no catálogo: mostra os dois
function todosComEsseNome(produtos, { catalogo, texto }) {
  if (produtos.length !== 1) return produtos;
  const ditas = palavras(texto);
  const doProduto = palavras(catalogo.find(({ id }) => id === produtos[0]).nome).filter((palavra) => ditas.includes(palavra));
  if (doProduto.length === 0) return produtos;
  const iguais = catalogo.filter(({ nome }) => doProduto.every((palavra) => palavras(nome).includes(palavra))).map(({ id }) => id);
  return iguais.length > 1 && iguais.length <= 9 ? iguais : produtos;
}

// "1,5 kg", "1kg e meio", "500 g": o carrinho só tem quantidade inteira. Sem isto,
// "1kg e meio" virava 1, e o total saía errado.
function pesoPedido(texto) {
  const escrito = normalizar(texto).replace(/r\$ ?\d+(?:[.,]\d+)?/g, ''); // preço não é peso
  if (/\d[.,]\d+ ?(?:kg|kilo|quilo)|\b\d{1,2}[.,]\d\b|\be meio\b|\bmeio (?:kg|kilo|quilo)|\b\d+ ?(?:g|gr|gramas)\b/.test(escrito)) return 'quebrado';
  return /\b\d+ ?(?:kgs?|kilos?|quilos?)\b|\b(?:um|dois|tres|quatro|cinco) (?:kilos?|quilos?)\b/.test(escrito) ? 'inteiro' : undefined;
}

// A IA esqueceu a hora ou as pessoas, mas o cliente escreveu com todas as letras
// ("20h30", "5 pessoas"). Só vale se aparecer uma vez: com duas, não dá para saber.
function completar(leitura, texto) {
  const escrito = normalizar(texto);
  // O cliente não falou de dia nem de hora, e a IA "chutou": fica sem, e o bot pergunta
  if (/^(hoje|agora)$/.test(normalizar(leitura.dia ?? '')) && !/\b(hoje?|hj|agora|ja|daqui|(?:ess|est|ness|nest)a (?:noite|tarde|manha))\b/.test(escrito)) leitura.dia = undefined;
  if (leitura.hora && !/\d|\b(uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|meia|meio)\b/.test(escrito)) leitura.hora = undefined;
  if (!['pedido', 'reserva', 'agendamento'].includes(leitura.acao)) return;
  const unico = (padrao) => {
    const achados = [...escrito.matchAll(padrao)];
    return achados.length === 1 ? achados[0][1] : undefined;
  };
  leitura.hora ??= unico(/\b(\d{1,2}(?:h(?:\d{2})?|:\d{2}))\b/g);
  if (leitura.acao === 'reserva') leitura.pessoas = Number(unico(/\b(\d{1,3}) (?:pessoas|lugares)\b/g)) || leitura.pessoas; // o que está escrito vale mais
}

// Lê o JSON do modelo e fica só com o que existe de verdade. Devolve null se
// não deu para aproveitar: aí vale a resposta das regras fixas (o menu).
function lerRespostaDaIA(conteudo, { catalogo, respostas, texto, carrinho }) {
  const bruto = String(conteudo ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
  let lido;
  try {
    lido = JSON.parse(bruto.slice(bruto.indexOf('{'), bruto.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
  if (!ACOES_DA_IA.includes(lido?.acao)) return null;
  const existe = (id) => catalogo.some((item) => item.id === id);
  const listaDe = (valor) => (Array.isArray(valor) ? valor : []);
  const quantidade = (valor) => (Number.isInteger(valor) && valor >= 1 && valor <= 999 ? valor : undefined);
  const leitura = {
    acao: lido.acao,
    itens: conferirItens(listaDe(lido.itens).filter((item) => existe(item?.id)).map(({ id, qtd, op }) => ({ id: peloNomeInteiro(id, { catalogo, texto }), qtd: quantidade(qtd), op: ['trocar', 'tirar'].includes(op) ? op : 'somar' })), { carrinho, catalogo, texto }),
    produtos: todosComEsseNome([...new Set(listaDe(lido.produtos).filter(existe).map((id) => peloNomeInteiro(id, { catalogo, texto })))], { catalogo, texto }),
    faltou: listaDe(lido.faltou).map((nome) => curto(nome, 40)).filter(Boolean).slice(0, 5),
    duvida: respostas.find(({ pergunta_curta }) => pergunta_curta === lido.duvida)?.pergunta_curta,
    entrega: ['entrega', 'retirada'].includes(lido.entrega) ? lido.entrega : undefined,
    bairro: curto(lido.bairro, 60),
    endereco: curto(lido.endereco, 120),
    dia: curto(lido.dia, 30),
    hora: curto(lido.hora, 10) || undefined,
    nome: curto(lido.nome, 60),
    pessoas: quantidade(lido.pessoas),
    servico: curto(lido.servico, 60),
    texto: fraseSegura(lido.texto),
    alergia: falaDeAlergia(texto),
    peso: pesoPedido(texto),
  };
  completar(leitura, texto);
  return JSON.parse(JSON.stringify(leitura)); // tira os campos vazios
}

// Leituras que não dependem de quem pergunta: "que horas fecha?" vale para todos.
// Só guarda quando não há conversa nem carrinho antes, que mudariam o sentido.
const SEM_CONTEXTO = ['produto', 'duvida', 'cardapio', 'fora', 'nao_sei'];
function chaveParaGuardar(corpo, { carrinho, texto }, historico) {
  if (historico.length > 0 || carrinho?.itens?.length > 0 || carrinho?.reserva) return '';
  const simples = normalizar(texto).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return JSON.stringify([corpo.model, corpo.messages[0].content, simples]);
}

module.exports = { chaveParaGuardar, SEM_CONTEXTO, perguntaParaIA, lerRespostaDaIA, fraseSegura, falaDeAlergia, dadosDoNegocio }; // @so-testes

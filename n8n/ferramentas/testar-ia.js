// Testa um serviço de IA antes de ligar o bot nele. Lê { url, chave, modelo } da
// entrada e devolve { parametros, ms, entrada, saida }, ou o erro explicado.
//
// Todos seguem "a API da OpenAI", mas cada um recusa um detalhe diferente. Por
// isso tenta alguns ajustes, em ordem, e fica com o primeiro que funciona.
const { perguntaParaIA, lerRespostaDaIA } = require('../code/ia.js');

const AJUSTES = [
  { reasoning_effort: 'none' }, // sem "pensar": mais rápido e barato (Ollama e outros)
  {},
  { reasoning_effort: 'low', max_tokens: 1200 }, // modelos que não deixam desligar
  { max_tokens: null, max_completion_tokens: 1200, temperature: null },
  { response_format: null }, // sem o formato: as instruções já pedem JSON
];

const EXPLICA = {
  401: 'A chave foi recusada. Confira se copiou inteira.',
  402: 'A conta está sem crédito.',
  403: 'A chave não tem permissão para usar este modelo.',
  404: 'Endereço ou modelo não encontrado. Confira o nome do modelo.',
  429: 'Limite do serviço atingido (ou conta sem crédito). Tente daqui a pouco.',
};

const contexto = {
  negocio: { nome: 'Padaria Teste', ramo: 'padaria', modos: ['pedido'] },
  catalogo: [{ id: 'P1', nome: 'Pão de queijo', categoria: 'Pães' }, { id: 'P2', nome: 'Baguete', categoria: 'Pães' }],
  respostas: [],
  texto: 'me vê seis pães de queijo pra amanhã',
};

async function tentar({ url, chave, modelo }, parametros) {
  const corpo = perguntaParaIA({
    ...contexto,
    instrucoes: require('node:fs').readFileSync(require('node:path').join(__dirname, '../../config/ia/atendente.md'), 'utf8'),
    modelo,
    parametros,
  });
  const inicio = Date.now();
  const resposta = await fetch(`${url.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(60_000), // o Ollama demora para carregar na primeira vez
  });
  const texto = await resposta.text();
  // O Gemini responde 400, e não 401, quando a chave está errada
  const status = resposta.status === 400 && /api key/i.test(texto) ? 401 : resposta.status;
  if (!resposta.ok) return { status, erro: texto.replaceAll(chave, '***').slice(0, 300) };
  const { choices, usage } = JSON.parse(texto);
  const leitura = lerRespostaDaIA(choices?.[0]?.message?.content, contexto);
  const [item] = leitura?.itens ?? [];
  if (leitura?.acao !== 'pedido' || item?.id !== 'P1' || item.qtd !== 6) return { status: 200, erro: 'o modelo respondeu, mas não entendeu o pedido de teste' };
  return { parametros, ms: Date.now() - inicio, entrada: usage?.prompt_tokens ?? 0, saida: usage?.completion_tokens ?? 0 };
}

(async () => {
  const servico = JSON.parse(require('node:fs').readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  let ultimo;
  for (const ajuste of AJUSTES) {
    ultimo = await tentar(servico, ajuste).catch((erro) => ({ erro: erro.cause?.code ?? erro.message, semRede: true }));
    if (!ultimo.erro) break;
    if (ultimo.semRede || [401, 402, 403, 404, 429].includes(ultimo.status)) break; // outro ajuste não resolve
  }
  if (ultimo.erro) {
    console.error(ultimo.semRede ? `Não consegui falar com ${servico.url} (${ultimo.erro}).` : `${EXPLICA[ultimo.status] ?? 'O serviço não aceitou.'}\nDetalhe: ${ultimo.erro}`);
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify(ultimo));
})();

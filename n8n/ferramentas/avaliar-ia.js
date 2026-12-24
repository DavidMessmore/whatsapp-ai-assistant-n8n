// Prova da IA: roda conversas de teste com o modelo do .env e mostra o placar.
// Usa o mesmo código dos workflows, com os dados de exemplo e a data parada em
// terça, 22/12/2026, 10h. Não toca no banco, na planilha nem no WhatsApp.
//
// Uso: node avaliar-ia.js [perfil...]   (sem perfil: todos)
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', '..');
const { decidir, montar } = require('../code/motor.js');
const { perguntaParaIA, lerRespostaDaIA } = require('../code/ia.js');

const AGORA = '2026-12-22T10:00:00.000-03:00';
const { LLM_BASE_URL = 'http://127.0.0.1:11434/v1', LLM_API_KEY = 'ollama', LLM_MODEL = 'qwen3.5:9b', LLM_PARAMETROS, AI_HISTORY = '6', AI_MAX_OUTPUT_TOKENS = '300' } = process.env;
const parametros = JSON.parse(LLM_PARAMETROS || '{"reasoning_effort":"none"}');

function lerCsv(arquivo) {
  const [cabecalho, ...linhas] = fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/)
    .map((linha) => [...linha.matchAll(/(?:"([^"]*)"|([^,]*))(?:,|$)/g)].map(([, comAspas, sem]) => comAspas ?? sem));
  return linhas.map((linha) => Object.fromEntries(cabecalho.map((coluna, i) => [coluna, linha[i]])));
}

function dadosDe(perfil) {
  const csv = (nome) => lerCsv(path.join(RAIZ, 'dados', 'exemplos', perfil, `${nome}.csv`));
  return {
    negocio: JSON.parse(fs.readFileSync(path.join(RAIZ, 'config', 'negocios', perfil, 'negocio.json'), 'utf8')),
    catalogo: csv('catalogo').map((item) => ({ ...item, preco: Number(item.preco), disponivel: item.disponivel === 'sim', antecedencia_horas: Number(item.antecedencia_horas) })),
    respostas: csv('respostas'),
    agenda: csv('agenda').map((faixa) => ({ ...faixa, dia_semana: Number(faixa.dia_semana), intervalo_min: Number(faixa.intervalo_min), capacidade: Number(faixa.capacidade) })),
  };
}

const CONSULTAS = {
  nenhuma: () => [],
  listar_categorias: ({ catalogo }) => [...new Set(catalogo.filter((i) => i.disponivel).map((i) => i.categoria))].map((categoria) => ({ categoria })),
  listar_itens: ({ catalogo }, { argumento }) => catalogo.filter((i) => i.disponivel && (!argumento || i.categoria === argumento)),
  buscar_itens: ({ catalogo }, { ids }) => catalogo.filter((i) => ids.includes(i.id)),
  respostas_frequentes: ({ respostas }) => respostas,
  horarios_livres: ({ agenda }) => agenda,
};

const gasto = { chamadas: 0, entrada: 0, saida: 0, tempos: [] };

async function perguntar(corpo) {
  const inicio = Date.now();
  const resposta = await fetch(`${LLM_BASE_URL.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${LLM_API_KEY}` },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(90_000),
  });
  const { choices, usage, error } = await resposta.json();
  if (!choices) throw new Error(`O modelo não respondeu (${resposta.status}): ${JSON.stringify(error ?? '').slice(0, 300)}`);
  gasto.chamadas += 1;
  gasto.entrada += usage?.prompt_tokens ?? 0;
  gasto.saida += usage?.completion_tokens ?? 0;
  gasto.tempos.push(Date.now() - inicio);
  return choices[0].message.content;
}

const emTexto = ({ texto, botoes = [], opcoes = [] }) => [texto, ...botoes.map((b) => `[${b.titulo}]`), ...opcoes.map((o) => `- ${o.titulo}: ${o.descricao ?? ''}`)].join('\n');

async function conversar(conversa, dados) {
  let sessao = null;
  let pedidos = 0;
  const historico = [];
  const erros = [];
  for (const [n, passo] of conversa.passos.entries()) {
    const entrada = { telefone: '5500900000001', mensagem: { texto: passo.diz, nome_perfil: 'Bia', canal: 'simulador' }, sessao, agora: AGORA };
    const { negocio, catalogo, respostas, agenda } = dados;
    const decisao = decidir({ ...entrada, negocio });
    let saiu = montar(entrada, { decisao, dados: CONSULTAS[decisao.consulta](dados, decisao), negocio });
    let bruto = null;
    const usou = saiu.ajuda;
    if (saiu.ajuda) {
      const contexto = { negocio, catalogo, respostas, agenda, carrinho: sessao?.carrinho, texto: passo.diz };
      bruto = await perguntar(perguntaParaIA({
        ...contexto,
        historico: historico.slice(-Number(AI_HISTORY)),
        instrucoes: fs.readFileSync(path.join(RAIZ, 'config', 'ia', 'atendente.md'), 'utf8'),
        modelo: LLM_MODEL,
        maximo: Number(AI_MAX_OUTPUT_TOKENS),
        parametros,
      }));
      const leitura = lerRespostaDaIA(bruto, contexto);
      if (leitura) saiu = montar(entrada, { decisao: { acao: 'ia', leitura }, dados: catalogo, respostas, agenda, negocio });
    }
    const respondido = saiu.respostas.map(emTexto).join('\n');
    if (saiu.solicitacao) pedidos += 1;
    const falhas = [
      ...(passo.tem ?? []).filter((regra) => !new RegExp(regra, 's').test(respondido)).map((regra) => `faltou: ${regra}`),
      ...(passo.nao ?? []).filter((regra) => new RegExp(regra).test(respondido)).map((regra) => `não podia ter: ${regra}`),
      ...(passo.pedidos !== undefined && passo.pedidos !== pedidos ? [`pedidos gravados: ${pedidos}, esperado ${passo.pedidos}`] : []),
      ...(passo.ia === false && usou ? ['gastou IA à toa'] : []),
    ];
    if (falhas.length > 0) erros.push({ passo: n + 1, diz: passo.diz, falhas, respondido, bruto });
    historico.push({ de: 'cliente', texto: passo.diz }, { de: 'bot', texto: saiu.respostas[0]?.texto ?? '' });
    sessao = { ...saiu.nova_sessao, atualizado_em: AGORA };
  }
  return erros;
}

(async () => {
  const pasta = path.join(RAIZ, 'tests', 'conversas-ia');
  const perfis = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(pasta).map((arquivo) => path.basename(arquivo, '.json'));
  console.log(`Modelo: ${LLM_MODEL}\n`);
  let certas = 0;
  let total = 0;
  let graves = 0;
  for (const perfil of perfis) {
    const dados = dadosDe(perfil);
    for (const conversa of JSON.parse(fs.readFileSync(path.join(pasta, `${perfil}.json`), 'utf8'))) {
      const erros = await conversar(conversa, dados);
      total += 1;
      if (erros.length === 0) certas += 1;
      else if (conversa.grave) graves += 1;
      console.log(`${erros.length === 0 ? 'ok   ' : conversa.grave ? 'GRAVE' : 'erro '} ${perfil}: ${conversa.nome}`);
      for (const { passo, diz, falhas, respondido, bruto } of erros) {
        console.log(`      passo ${passo}, "${diz}"\n      ${falhas.join('\n      ')}\n      IA: ${bruto}\n      respondeu: ${respondido.replace(/\n+/g, ' / ').slice(0, 400)}`);
      }
    }
  }
  const { chamadas, entrada, saida, tempos } = gasto;
  tempos.sort((a, b) => a - b);
  console.log(`\nAcertos: ${certas} de ${total} (${Math.round((certas / total) * 100)}%). Falhas em conversa grave (preço, total, alergia, envio): ${graves}`);
  console.log(`IA: ${chamadas} chamadas, ${entrada + saida} tokens (por chamada: ${Math.round(entrada / chamadas)} de entrada, ${Math.round(saida / chamadas)} de saída), ${(tempos[tempos.length >> 1] / 1000).toFixed(1)} s na metade dos casos`);
  process.exitCode = graves > 0 || certas / total < 0.9 ? 1 : 0;
})().catch((erro) => {
  console.error(erro.message);
  process.exitCode = 1;
});

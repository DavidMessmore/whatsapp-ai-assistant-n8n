// Testes da parte da IA que não dependem do modelo: aqui a "IA" é fingida, e
// responde certo, errado ou com coisa inventada. A prova com um modelo de
// verdade é o scripts\avaliar-ia.ps1.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { decidir, montar } = require('./motor.js');
const { perguntaParaIA, lerRespostaDaIA, fraseSegura, chaveParaGuardar } = require('./ia.js');

const negocio = JSON.parse(fs.readFileSync(path.join(__dirname, '../../config/negocios/padaria/negocio.json'), 'utf8'));
const produto = (id, nome, preco, extra = {}) => ({ id, nome, categoria: 'Geral', preco, unidade: 'un', disponivel: true, descricao: '', alergenicos_ou_obs: '', antecedencia_horas: 0, ...extra });
const catalogo = [
  produto('P1', 'Pão de queijo', 4.5, { alergenicos_ou_obs: 'Contém leite e ovo' }),
  produto('P2', 'Baguete', 9.5),
  produto('P3', 'Quiche de queijo', 12, { disponivel: false }),
  produto('B1', 'Bolo de cenoura', 38),
  produto('B2', 'Bolo de aniversário', 75, { unidade: 'kg', antecedencia_horas: 48 }),
];
const respostas = [{ pergunta_curta: 'Horário', resposta: 'Das 6h às 20h.' }];
const agora = '2026-12-22T10:00:00.000-03:00';
const entradaDe = (texto, sessao = null, mais = {}) => ({ telefone: '5500900000001', mensagem: { texto, nome_perfil: 'Bia', ...mais }, sessao, agora });
const sessaoCom = (carrinho, estado = 'carrinho') => ({ estado, carrinho, atualizado_em: agora });

function comIA(texto, resposta, sessao = null, mais = {}) {
  const contexto = { negocio, catalogo, respostas, agenda: [], carrinho: sessao?.carrinho, texto, ...mais };
  const leitura = lerRespostaDaIA(typeof resposta === 'string' ? resposta : JSON.stringify(resposta), contexto);
  return leitura && montar(entradaDe(texto, sessao), { decisao: { acao: 'ia', leitura }, dados: catalogo, respostas, agenda: contexto.agenda, negocio: contexto.negocio });
}
const pedeAjuda = (texto, sessao) => {
  const entrada = entradaDe(texto, sessao);
  const decisao = decidir({ ...entrada, negocio });
  return montar(entrada, { decisao, dados: catalogo, negocio }).ajuda;
};

test('a IA só é chamada quando as regras não resolvem', () => {
  const menu = sessaoCom({}, 'menu');
  const comPao = sessaoCom({ itens: [{ id: 'P1', qtd: 2 }] });
  for (const texto of ['oi', 'Olá, bom dia!', 'boa noite tudo bem?']) assert.equal(pedeAjuda(texto, null), false, texto);
  for (const texto of ['menu', 'atendente', 'oi', 'valeu!', 'muito obrigada', '2 baguete, 1 pão de queijo']) assert.equal(pedeAjuda(texto, menu), false, texto);
  assert.equal(pedeAjuda('entrega, Centro, Rua Exemplo 10, amanhã 17h', comPao), false);
  assert.equal(pedeAjuda('tem pão de queijo?', null), true);
  for (const texto of ['quanto custa o bolo', 'me vê uns pãezinhos']) assert.equal(pedeAjuda(texto, menu), true, texto);
  for (const texto of ['vocês entregam no centro?', 'na verdade são 3 baguetes']) assert.equal(pedeAjuda(texto, comPao), true, texto);
});

test('com uma pessoa atendendo ou com botão, a IA não entra', () => {
  const entrada = entradaDe('quanto custa?', { ...sessaoCom({}, 'atendente'), humano: true });
  assert.equal(montar(entrada, { decisao: decidir({ ...entrada, negocio }), dados: [], negocio }).ajuda, false);
  const toque = { ...entradaDe('', sessaoCom({}, 'menu')), mensagem: { id_do_botao: 'xyz' } };
  assert.equal(montar(toque, { decisao: decidir({ ...toque, negocio }), dados: [], negocio }).ajuda, false);
});

test('os preços não vão para a IA', () => {
  const { messages } = perguntaParaIA({ instrucoes: 'x', negocio, catalogo, respostas, texto: 'oi', modelo: 'm' });
  assert.match(messages[0].content, /P1: Pão de queijo/);
  assert.doesNotMatch(JSON.stringify(messages), /4[.,]5|9[.,]5|R\$/);
});

test('ajustes do provedor entram, e um valor nulo tira o campo', () => {
  const corpo = perguntaParaIA({ instrucoes: 'x', negocio, catalogo, respostas, texto: 'oi', modelo: 'm', parametros: { max_tokens: null, max_completion_tokens: 200 } });
  assert.equal('max_tokens' in corpo, false);
  assert.equal(corpo.max_completion_tokens, 200);
});

test('catálogo grande: vão só os produtos que têm a ver, e os do carrinho', () => {
  const grande = [...Array.from({ length: 300 }, (_, i) => produto(`X${i}`, `Produto ${String.fromCharCode(97 + (i % 26))}${i}`, 1)), ...catalogo];
  const { messages } = perguntaParaIA({ instrucoes: 'x', negocio, catalogo: grande, respostas, texto: 'tem paozinho de queijo?', carrinho: { itens: [{ id: 'X299', qtd: 1 }] }, modelo: 'm' });
  const linhas = messages[0].content.match(/^\w+: .*;/gm);
  assert.ok(linhas.length <= 61);
  assert.match(messages[0].content, /P1: Pão de queijo/);
  assert.match(messages[0].content, /X299:/);
});

test('pedido inteiro: total e taxa saem do código, e nada é gravado', () => {
  const r = comIA('6 pães de queijo pra entregar no Centro, Rua A 10, amanhã 5 da tarde', { acao: 'pedido', itens: [{ id: 'P1', qtd: 6 }], entrega: 'entrega', bairro: 'centro', endereco: 'Rua A 10', dia: 'amanhã', hora: '17:00' });
  assert.match(r.respostas[0].texto, /Total: R\$ 32,00/);
  assert.match(r.respostas[0].texto, /privacidade|Usamos seu número/);
  assert.equal(r.solicitacao, null);
  assert.equal(r.nova_sessao.estado, 'resumo');
});

test('"sim" no resumo envia; fora dele, ou com qualquer dúvida, não', () => {
  const { nova_sessao } = comIA('2 baguetes pra hoje 15h, retiro', { acao: 'pedido', itens: [{ id: 'P2', qtd: 2 }], entrega: 'retirada', dia: 'hoje', hora: '15:00' });
  const sessao = { ...nova_sessao, atualizado_em: agora };
  const responder = (texto, s = sessao) => {
    const entrada = entradaDe(texto, s);
    return montar(entrada, { decisao: decidir({ ...entrada, negocio }), dados: catalogo, negocio });
  };
  for (const texto of ['sim', 'Sim, pode enviar!', 'confirmo', 'pode mandar']) {
    const { solicitacao } = responder(texto);
    assert.equal(solicitacao?.total, 19, texto);
    assert.equal(solicitacao.origem, 'ia');
  }
  for (const texto of ['sim, mas tira uma', 'ok', 'acho que sim', 'não', 'pode enviar amanhã?', 'espera']) assert.equal(responder(texto).solicitacao, null, texto);
  assert.equal(responder('sim', { ...sessao, estado: 'menu' }).solicitacao, null);
  // O preço mudou depois do resumo: mostra de novo em vez de enviar
  const entrada = entradaDe('sim', sessao);
  const mudou = montar(entrada, { decisao: decidir({ ...entrada, negocio }), dados: catalogo.map((i) => ({ ...i, preco: i.preco + 1 })), negocio });
  assert.equal(mudou.solicitacao, null);
  assert.match(mudou.respostas[0].texto, /mudou/);
});

test('a IA repetiu o carrinho: não soma de novo', () => {
  const sessao = sessaoCom({ itens: [{ id: 'P1', qtd: 2 }] });
  const r = comIA('entrega na rua B 25, centro', { acao: 'pedido', itens: [{ id: 'P1', qtd: 2 }], entrega: 'entrega', bairro: 'Centro', endereco: 'rua B 25' }, sessao);
  assert.deepEqual(r.nova_sessao.carrinho.itens, [{ id: 'P1', qtd: 2 }]);
  const mais = comIA('mais 3 pães de queijo', { acao: 'pedido', itens: [{ id: 'P1', qtd: 3 }] }, sessao);
  assert.equal(mais.nova_sessao.carrinho.itens[0].qtd, 5);
  const troca = comIA('na verdade são 5 pães de queijo', { acao: 'pedido', itens: [{ id: 'P1', qtd: 5 }] }, sessao);
  assert.equal(troca.nova_sessao.carrinho.itens[0].qtd, 5);
});

test('nome inteiro vale mais que o palpite da IA', () => {
  const r = comIA('quero um bolo de aniversário', { acao: 'pedido', itens: [{ id: 'B1', qtd: 1 }] });
  assert.deepEqual(r.nova_sessao.carrinho.itens, [{ id: 'B2', qtd: 1 }]);
  assert.match(comIA('quanto custa o bolo?', { acao: 'produto', produtos: ['B1'] }).respostas[0].opcoes.map((o) => o.titulo).join(), /cenoura.*aniversário/);
});

test('dia que não deu para entender nunca vira hoje', () => {
  const dia = (d) => comIA('2 baguetes', { acao: 'pedido', itens: [{ id: 'P2', qtd: 2 }], entrega: 'retirada', dia: d, hora: '15:00' });
  assert.match(dia('30').respostas[0].texto, /30\/12.*15:00/);
  assert.match(dia('2026-12-30').respostas[0].texto, /30\/12.*15:00/);
  assert.match(dia('quarta que vem').respostas[0].texto, /23\/12.*15:00/);
  const perdido = dia('depois do natal');
  assert.match(perdido.respostas[0].texto, /Não entendi o dia "depois do natal"/);
  assert.equal(perdido.nova_sessao.carrinho.quando, undefined);
});

test('indisponível e inventado não entram no carrinho', () => {
  assert.match(comIA('2 quiches de queijo', { acao: 'pedido', itens: [{ id: 'P3', qtd: 2 }] }).respostas[0].texto, /indisponível/);
  const r = comIA('quero croissant', { acao: 'pedido', itens: [{ id: 'CRO9', qtd: 2 }], faltou: ['croissant'] });
  assert.match(r.respostas[0].texto, /Não encontrei "croissant"/);
  assert.equal(r.nova_sessao.carrinho.itens, undefined);
});

test('alergia: só o cadastro, com uma pessoa para confirmar', () => {
  const r = comIA('o pão de queijo tem lactose?', { acao: 'produto', produtos: ['P1'] });
  assert.match(r.respostas[0].texto, /Contém leite e ovo/);
  assert.match(r.respostas[0].texto, /confirme com a equipe/);
  assert.match(comIA('a baguete é sem glúten?', { acao: 'conversa', texto: 'Pode comer tranquilo!' }).respostas[0].texto, /confirme com a equipe/);
});

test('frase livre da IA que promete algo é descartada', () => {
  for (const frase of ['Fica R$ 10', 'Temos sim!', 'Seu pedido está confirmado', 'Te dou desconto', 'Veja www.x.com', 'É sem glúten', 'Chega às 5', '']) assert.equal(fraseSegura(frase), '', frase);
  assert.equal(fraseSegura('Que bom que gostou! 😊'), 'Que bom que gostou! 😊');
});

test('resposta ruim do modelo: null, e vale a das regras fixas', () => {
  for (const ruim of ['', 'não sei', '{"acao":', '{"acao":"dar_desconto"}', '[]', 'null']) assert.equal(comIA('x', ruim), null, ruim);
  assert.ok(comIA('oi', '<think>hum {</think>```json\n{"acao":"conversa"}\n```'));
});

test('valores absurdos são ignorados', () => {
  const r = comIA('baguete', { acao: 'pedido', itens: [{ id: 'P2', qtd: -5 }, { id: 'P1', qtd: 99999 }], nome: 'x'.repeat(500), entrega: 'drone' });
  assert.equal(r.nova_sessao.carrinho.itens, undefined);
  assert.equal(r.nova_sessao.carrinho.nome, undefined);
});

test('só guarda pergunta que vale para qualquer cliente', () => {
  const corpo = perguntaParaIA({ instrucoes: 'x', negocio, catalogo, respostas, texto: 'Que horas fecha?', modelo: 'm' });
  const chave = chaveParaGuardar(corpo, { texto: 'Que horas fecha?', carrinho: {} }, []);
  assert.equal(chave, chaveParaGuardar(corpo, { texto: 'que horas fecha', carrinho: {} }, []));
  assert.equal(chaveParaGuardar(corpo, { texto: 'e esse?', carrinho: {} }, [{ de: 'bot', texto: 'a' }]), '');
  assert.equal(chaveParaGuardar(corpo, { texto: 'quanto deu?', carrinho: { itens: [{ id: 'P1', qtd: 1 }] } }, []), '');
});

test('reserva: hora sem dia pergunta o dia', () => {
  const restaurante = JSON.parse(fs.readFileSync(path.join(__dirname, '../../config/negocios/restaurante/negocio.json'), 'utf8'));
  const agenda = [2, 3, 4, 6].map((dia_semana) => ({ servico: 'Mesa', dia_semana, hora_inicio: '19:00', hora_fim: '23:00', intervalo_min: 30, capacidade: 30 }));
  const sem = comIA('mesa pra 2 às 20h', { acao: 'reserva', pessoas: 2, hora: '20:00' }, null, { negocio: restaurante, agenda });
  assert.match(sem.respostas[0].texto, /em qual dia/);
  const com = comIA('mesa pra 2 sábado às 20h', { acao: 'reserva', pessoas: 2, hora: '20:00', dia: 'sábado' }, null, { negocio: restaurante, agenda });
  assert.match(com.respostas[0].texto, /Sábado.*20:00/);
  assert.equal(com.solicitacao, null);
});

test('no resumo da reserva, mudar a hora não muda o dia, e o que sobrou não some calado', () => {
  const restaurante = JSON.parse(fs.readFileSync(path.join(__dirname, '../../config/negocios/restaurante/negocio.json'), 'utf8'));
  const agenda = [0, 2, 3, 4, 6].map((dia_semana) => ({ servico: 'Mesa', dia_semana, hora_inicio: '19:00', hora_fim: '23:00', intervalo_min: 30, capacidade: 30 }));
  const responder = (texto) => {
    const sessao = sessaoCom({ nome: 'Bia', reserva: { tipo: 'reserva', servico: 'Mesa', pessoas: 4, dia: '2026-12-26', quando: '2026-12-26T20:00' } }, 'r_resumo');
    const entrada = entradaDe(texto, sessao);
    return montar(entrada, { decisao: decidir({ ...entrada, negocio: restaurante }), dados: agenda, negocio: restaurante });
  };
  const hora = responder('20h30');
  assert.match(hora.respostas[0].texto, /26\/12.*20:30/);
  assert.equal(hora.ajuda, false);
  const mais = responder('melhor pra 5 pessoas, 20h30');
  assert.match(mais.respostas[0].texto, /Não entendi uma parte/);
  assert.match(mais.respostas[0].texto, /26\/12/);
  assert.equal(mais.ajuda, true);
});

test('a IA esqueceu a hora ou as pessoas que o cliente escreveu: o código completa', () => {
  const ler = (texto, resposta) => lerRespostaDaIA(JSON.stringify(resposta), { catalogo, respostas, texto });
  const r = ler('melhor pra 5 pessoas, 20h30', { acao: 'reserva' });
  assert.equal(r.hora, '20h30');
  assert.equal(r.pessoas, 5);
  assert.equal(ler('mesa para 25 pessoas', { acao: 'reserva', pessoas: 2 }).pessoas, 25);
  assert.equal(ler('entre 19h e 20h', { acao: 'reserva' }).hora, undefined);
  assert.equal(ler('abre 8h?', { acao: 'duvida', duvida: 'Horário' }).hora, undefined);
  const troca = comIA('melhor 4 baguetes', { acao: 'pedido', itens: [{ id: 'P2', qtd: 4 }] }, sessaoCom({ itens: [{ id: 'P2', qtd: 2 }] }));
  assert.equal(troca.nova_sessao.carrinho.itens[0].qtd, 4);
});

test('peso quebrado não vira 1 calado, e dia que ninguém falou não vira hoje', () => {
  const um = { acao: 'pedido', itens: [{ id: 'B1', qtd: 1 }], dia: 'hoje' };
  for (const texto of ['bolo de cenoura de 1kg e meio, tem como?', 'bolo de cenoura 1,5 kg', 'bolo de cenoura de 1.7kg', 'bolo de cenoura de 2 kg', 'meio quilo de bolo de cenoura']) {
    const r = comIA(texto, um);
    assert.match(r.respostas[0].texto, /quantidades inteiras/, texto);
    assert.equal(r.nova_sessao.carrinho.itens, undefined, texto);
  }
  // Produto vendido por quilo: quilos inteiros servem
  assert.equal(comIA('bolo de aniversário de 2 kg', { acao: 'pedido', itens: [{ id: 'B2', qtd: 2 }] }).nova_sessao.carrinho.itens[0].qtd, 2);
  const ler = (texto, resposta) => lerRespostaDaIA(JSON.stringify(resposta), { catalogo, respostas, texto });
  for (const texto of ['2 baguetes às 17h30', '2 baguetes por R$ 9,5', 'rua 10, 5 e meia']) assert.equal(ler(texto, um).peso, undefined, texto);
  assert.equal(ler('quero um bolo', { ...um, hora: '10:00' }).dia, undefined);
  assert.equal(ler('quero um bolo', { ...um, hora: '10:00' }).hora, undefined);
  assert.equal(ler('quero um bolo pra hj às 10', { ...um, hora: '10:00' }).dia, 'hoje');
  assert.equal(ler('jantar essa noite, oito horas', { acao: 'reserva', dia: 'hoje', hora: '20:00' }).hora, '20:00');
});

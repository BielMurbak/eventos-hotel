import { readdir, readFile } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { z } from 'zod';
import { conferirCadastro } from '../compartilhado/geometria.ts';
import { eventoSchema, itemSchema, layoutSchema, type Layout, type Progresso } from '../compartilhado/tipos.ts';
import { criarProvedor, geradorAtual } from './configuracao.ts';
import { planejarEvento } from './planejar.ts';
import { ErroDoGerador, type Provedor } from './provedores/tipos.ts';

const PORTA = 3340;
const PASTA_EXEMPLOS = fileURLToPath(new URL('../exemplos/', import.meta.url));

const pedidoSchema = z.object({
  evento: eventoSchema,
  travados: z.array(itemSchema).max(500).default([]),
  ajuste: z
    .object({ instrucao: z.string().trim().min(3).max(500), itens: z.array(itemSchema).min(1).max(3000) })
    .optional(),
  evitar: z.array(z.string().max(1000)).max(5).default([]),
});

const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 3_000_000 });
/** Uma geração por vez, pra um clique repetido não gastar à toa. */
let gerando = false;

// O servidor só atende este computador. Isto barra sites que tentem chegar nele pelo navegador.
app.addHook('onRequest', async (req, res) => {
  if (!['127.0.0.1', 'localhost'].includes(req.hostname.split(':')[0] ?? '')) {
    return res.code(403).send({ erro: 'Acesso só pelo próprio computador.' });
  }
});

app.post('/api/planejar', async (req, res) => {
  const lido = pedidoSchema.safeParse(req.body);
  if (!lido.success) {
    const detalhes = lido.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`);
    return res.code(400).send({ erro: 'Confira o cadastro.', detalhes });
  }
  const { evento, ...opcoes } = lido.data;
  const problemas = conferirCadastro(evento);
  if (problemas.length > 0) return res.code(400).send({ erro: 'Antes de gerar, corrija:', detalhes: problemas });
  if (gerando) return res.code(409).send({ erro: 'Já tem um layout sendo gerado. Espere terminar.' });

  gerando = true;
  const cancelar = new AbortController();
  const saida = new PassThrough();
  const avisar = (p: Progresso) => {
    if (!saida.destroyed) saida.write(`${JSON.stringify(p)}\n`);
  };
  res.raw.on('close', () => cancelar.abort());

  const gerar = async () => {
    const provedor: Provedor = criarProvedor(geradorAtual());
    await planejarEvento(evento, opcoes, provedor, avisar, cancelar.signal);
    if (provedor.uso) app.log.warn(`Uso (${provedor.nome}): ${provedor.uso.entrada} tokens de entrada, ${provedor.uso.saida} de saída.`);
  };
  void gerar()
    .catch((e: unknown) => {
      const conhecido = e instanceof ErroDoGerador;
      if (conhecido) app.log.warn(e.detalhe);
      else app.log.error(e);
      avisar({ tipo: 'falha', mensagem: conhecido ? e.message : 'Algo deu errado ao montar o layout. Tente de novo.' });
    })
    .finally(() => {
      gerando = false;
      saida.end();
    });

  return res.type('application/x-ndjson').header('cache-control', 'no-store').send(saida);
});

/** Diz se dá pra gerar neste computador, sem mostrar chave nem tecnologia. */
app.get('/api/situacao', async () => ({ pronto: geradorAtual() !== null }));

/** Modelos prontos. Um arquivo com defeito é ignorado e não derruba a lista. */
app.get('/api/exemplos', async () => {
  const arquivos = (await readdir(PASTA_EXEMPLOS)).filter((a) => a.endsWith('.json')).sort();
  const layouts: Layout[] = [];
  for (const arquivo of arquivos) {
    try {
      layouts.push(layoutSchema.parse(JSON.parse(await readFile(PASTA_EXEMPLOS + arquivo, 'utf8'))));
    } catch {
      app.log.warn(`Modelo ignorado, porque está fora do formato: ${arquivo}`);
    }
  }
  return layouts;
});

await app.listen({ host: '127.0.0.1', port: PORTA });
console.log(`Servidor pronto em http://127.0.0.1:${PORTA}`);

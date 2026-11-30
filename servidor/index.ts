import { readdir, readFile } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { z } from 'zod';
import { conferirCadastro } from '../compartilhado/geometria.ts';
import { eventoSchema, itemSchema, type Progresso } from '../compartilhado/tipos.ts';
import { planejarEvento } from './planejar.ts';
import { provedorClaude, temClaude } from './provedores/claude.ts';
import { provedorConversa } from './provedores/conversa.ts';
import { chaveGemini, provedorGemini } from './provedores/gemini.ts';
import { ErroDeIA, type Provedor } from './provedores/tipos.ts';

const PORTA = 3340;
const PASTA_EXEMPLOS = fileURLToPath(new URL('../exemplos/', import.meta.url));

const pedidoSchema = z.object({
  evento: eventoSchema,
  travados: z.array(itemSchema).max(500),
  ia: z.enum(['gemini', 'haiku', 'sonnet', 'conversa']),
});

function escolherProvedor(ia: z.infer<typeof pedidoSchema>['ia']): Provedor {
  if (ia === 'gemini') return provedorGemini();
  if (ia === 'conversa') return provedorConversa();
  return provedorClaude(ia);
}

const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 1_000_000 });
/** Uma geração por vez, pra um clique repetido não gastar o limite da assinatura. */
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
    const detalhes = lido.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    return res.code(400).send({ erro: 'Confira o cadastro.', detalhes });
  }
  const { evento, travados, ia } = lido.data;
  const problemas = conferirCadastro(evento);
  if (problemas.length > 0) return res.code(400).send({ erro: 'Confira o cadastro.', detalhes: problemas });
  if (gerando) return res.code(409).send({ erro: 'Já tem um layout sendo gerado. Espere terminar.' });

  gerando = true;
  const cancelar = new AbortController();
  const saida = new PassThrough();
  const avisar = (p: Progresso) => {
    if (!saida.destroyed) saida.write(`${JSON.stringify(p)}\n`);
  };
  res.raw.on('close', () => cancelar.abort());

  void planejarEvento(evento, travados, escolherProvedor(ia), avisar, cancelar.signal)
    .catch((e: unknown) => {
      if (!(e instanceof ErroDeIA)) app.log.error(e);
      avisar({
        tipo: 'falha',
        mensagem: e instanceof ErroDeIA ? e.message : 'Deu um erro inesperado no servidor. Veja o terminal.',
      });
    })
    .finally(() => {
      gerando = false;
      saida.end();
    });

  return res.type('application/x-ndjson').header('cache-control', 'no-store').send(saida);
});

/** Diz quais IAs estão prontas neste computador, sem mostrar chave nenhuma. */
app.get('/api/ias', async () => ({ gemini: chaveGemini() !== '', claude: temClaude() }));

/** Layouts salvos, pra mostrar o sistema sem usar IA. */
app.get('/api/exemplos', async () => {
  const arquivos = (await readdir(PASTA_EXEMPLOS)).filter((a) => a.endsWith('.json')).sort();
  return Promise.all(arquivos.map(async (a) => JSON.parse(await readFile(PASTA_EXEMPLOS + a, 'utf8')) as unknown));
});

await app.listen({ host: '127.0.0.1', port: PORTA });
console.log(`Servidor pronto em http://127.0.0.1:${PORTA}`);

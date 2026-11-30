import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { ErroDoGerador, type Provedor } from './tipos.ts';

const PASTA = fileURLToPath(new URL('../../pedidos/', import.meta.url));
const TEMPO_MAXIMO = 15 * 60_000;

/**
 * Modo Conversa: grava o pedido numa pasta e espera alguém (por exemplo, o
 * Claude numa conversa) salvar a resposta do lado.
 */
export function provedorConversa(): Provedor {
  return {
    nome: 'Conversa (resposta por arquivo)',
    preparar: async () => {
      await mkdir(PASTA, { recursive: true });
    },
    async planejar(pedido, esquema, sinal) {
      const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 4)}`;
      const resposta = join(PASTA, `${id}.resposta.json`);
      await writeFile(
        join(PASTA, `${id}.pedido.md`),
        `${pedido}\n\n# Onde responder\nSalve só o JSON em \`${id}.resposta.json\`, nesta mesma pasta, seguindo este esquema:\n\n${JSON.stringify(esquema)}\n`,
      );
      const limite = Date.now() + TEMPO_MAXIMO;
      while (Date.now() < limite) {
        if (sinal.aborted) throw new ErroDoGerador('Geração cancelada.');
        try {
          return JSON.parse(await readFile(resposta, 'utf8'));
        } catch {
          // Ainda não existe ou está sendo gravada.
        }
        await esperar(1000);
      }
      throw new ErroDoGerador('Ninguém respondeu o pedido em 15 minutos.');
    },
  };
}

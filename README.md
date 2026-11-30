# Salão IA

Protótipo que monta salões de evento com IA. Você cadastra a sala, as portas, os pilares, os móveis e o que o cliente quer. **A IA planeja a distribuição**, o programa confere as medidas e devolve os erros pra ela corrigir. Depois, dá pra arrastar tudo e exportar a imagem pra equipe de montagem.

É uma versão de teste: não tem login, banco de dados nem cobrança.

## Como rodar

Você precisa do [Node.js](https://nodejs.org) 22 ou mais novo e do Git.

```
git clone https://github.com/BielMurbak/eventos-hotel.git
cd eventos-hotel
npm install
npm run dev
```

Abra <http://127.0.0.1:5180>. Pra parar, aperte `Ctrl + C` no terminal.

### Sem conta nem chave
Escolha um layout em **Exemplos prontos**. Eles foram feitos por IA e ficam salvos no projeto. Dá pra arrastar os móveis, mudar a sala, conferir as medidas e exportar a imagem.

### Pra gerar eventos novos de graça
1. Entre em <https://aistudio.google.com/apikey> com a sua conta Google e crie uma chave. **Não ative o faturamento (billing)** nesse projeto: com ele ativo, o uso pode ser cobrado.
2. Faça uma cópia do arquivo `.env.example` com o nome `.env`.
3. Cole a chave depois de `GEMINI_API_KEY=` e salve.
4. Recarregue a página, escolha **Gemini 3.8 Flash** e clique em **Gerar com IA**.

O plano grátis tem limite de uso, que aparece no AI Studio. Nele, **o Google pode usar o que for enviado, e pessoas podem revisar**. Use só eventos inventados, sem dados de clientes ou do hotel.

Cada pessoa usa a própria chave. O `.env` fica fora do Git: **nunca envie sua chave pro repositório**.

### Outras IAs
- **Haiku e Sonnet (assinatura):** usam o Claude Code instalado e logado no seu computador (`claude auth login`). O programa ignora chaves de API e só aceita login de assinatura. Confira também se os créditos de uso estão desligados em claude.ai, em Configurações > Uso. É **só pra teste pessoal**: a Anthropic não permite usar a assinatura pra atender clientes.
- **Conversa com o Claude:** grava o pedido na pasta `pedidos/` e espera até 15 minutos por um arquivo de resposta.

## Como usar

| Quero | Como fazer |
|---|---|
| Mover um item | Arraste. Ele encaixa de 5 em 5 cm. |
| Mover vários | Shift + clique em cada um e arraste um deles. |
| Girar | Selecione e aperte `R` (15 graus por vez). |
| Remover | Selecione e aperte `Delete`. |
| Mudar as cadeiras da mesa | Selecione e use `−` e `+`. |
| Manter algo no lugar | Selecione e clique em **Travar**. A IA monta o resto em volta. |
| Fazer uma sala irregular | Em **Sala**, use `+` pra dividir uma parede e **Arrastar cantos**. |
| Ver onde está um erro | Clique no erro, e os itens ficam selecionados. |
| Mandar pra equipe | **Imagem pra montagem** traz o salão, as quantidades, a data e um alerta se houver erro. |

O último trabalho fica salvo no navegador. **Salvar arquivo** baixa o layout em JSON. Se você colocar esse arquivo em `exemplos/`, ele aparece na lista de exemplos.

## Como funciona

1. `servidor/pedido.ts` junta as **skills**, a sala e os espaçamentos já calculados.
2. A IA decide onde fica cada conjunto e explica o motivo.
3. `compartilhado/conferencia.ts` confere paredes, batidas, portas, itens fixos, estoque, lugares, passagens e se todo lugar tem caminho até uma porta.
4. Se houver erro, a IA recebe a lista e corrige. São **no máximo 3 chamadas por geração**. Se ainda sobrar erro, o sistema mostra o melhor layout e avisa.

| Pasta | O que tem |
|---|---|
| `skills/` | O que a IA aprende. São textos que dá pra editar sem programar, e a mudança vale na próxima geração. |
| `compartilhado/` | Medidas e conferência, usadas na tela e no servidor. |
| `servidor/` | Pedido pra IA e correções. Cada IA fica em `provedores/`. |
| `src/` | A tela, feita com React e Konva. |
| `exemplos/` | Layouts prontos. |
| `ferramentas/` | Comparação entre IAs. |

### Comparar IAs
Este comando passa os mesmos 4 eventos por uma IA e mostra acertos, tentativas e tempo:

```
npm run avaliar -- gemini
npm run avaliar -- haiku curso
```

Cada evento pode usar até 3 chamadas. Com `--salvar`, os layouts que passarem vão pra `exemplos/` e substituem os de mesmo nome.

### Testes
```
npm test
npm run typecheck
```

## Limites desta versão

- Medidas, móveis e distâncias são **exemplos**. Troque pelos dados reais do hotel.
- A conferência **não substitui um responsável técnico**. Lotação, saídas de emergência e acessibilidade precisam seguir os bombeiros do estado e as normas, como a NBR 9050 e a NBR 9077.
- Paredes curvas precisam ser aproximadas com vários trechos retos.
- O servidor só atende o próprio computador. **Não publique esta versão na internet**: ela não tem login.

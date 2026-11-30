# Eventos Hotel

Protótipo que organiza salões de eventos. Você informa o evento, o salão e os móveis. O sistema propõe um layout, confere as medidas e prepara a folha pra equipe de montagem.

É uma versão de teste: não tem login, banco de dados nem cobrança. O caminho até virar produto está no [PLANO.md](PLANO.md).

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
Clique no nome do evento, no topo, e escolha um dos **12 modelos prontos**. Dá pra editar, corrigir, ver em 3D, imprimir e baixar a folha. Só não dá pra gerar layouts novos nem pedir mudanças por texto.

### Pra gerar layouts de graça
1. Entre em <https://aistudio.google.com/apikey> com a sua conta Google e crie uma chave. **Não ative o faturamento (billing)** nesse projeto: com ele ativo, o uso pode ser cobrado.
2. Faça uma cópia do arquivo `.env.example` com o nome `.env`.
3. Cole a chave depois de `GEMINI_API_KEY=` e salve.
4. Clique em **Gerar layout**. Não precisa reiniciar.

O plano grátis tem limite de uso, que aparece no AI Studio. Nele, **o Google pode usar o que for enviado, e pessoas podem revisar**. Use só eventos inventados, sem dados de clientes ou do hotel.

Cada pessoa usa a própria chave. O `.env` fica fora do Git: **nunca envie sua chave pro repositório**.

### Escolher o gerador
A tela não mostra qual gerador está em uso. Pra escolher, coloque `GERADOR=` no `.env`:

| Valor | O que usa |
|---|---|
| `gemini` | A chave do passo anterior. É o padrão quando há uma chave. |
| `haiku` ou `sonnet` | O Claude Code instalado neste computador, com login de assinatura (`claude auth login`). Sem chave do Gemini, o padrão é `haiku`. |
| `conversa` | Grava o pedido em `pedidos/` e espera até 15 minutos por um arquivo de resposta. |

Com `haiku` e `sonnet`, o programa ignora chaves de API e só aceita login de assinatura. Ele não consegue ver se os créditos de uso estão ligados, então confira em claude.ai, em Configurações > Uso. Esse modo é **só pra teste pessoal**: a Anthropic não permite usar a assinatura pra atender clientes.

Se a geração falhar, o motivo técnico aparece no terminal.

## Como usar

### Montar o salão
Na aba **Salão**, escolha o formato mais parecido e ajuste as medidas. O formato **Dois salões com diagonal** serve pra um salão grande ligado a um menor. Em **Desenhar no salão**:

| Quero | Como fazer |
|---|---|
| Mover um canto | Arraste o círculo. Ele se alinha com os outros cantos. |
| Curvar uma parede | Arraste o losango pra fora ou pra dentro. |
| Criar um canto | Clique duas vezes no losango. |
| Remover um canto | Clique duas vezes no círculo. |

### Escolher as mesas e as cadeiras
Na aba **Evento**, em **Mesas e cadeiras**:

- **Automático**: o gerador decide quantas mesas usar e quantas cadeiras pôr em cada uma.
- **Eu escolho**: você escolhe o tipo de mesa, quantas mesas e quantas cadeiras por mesa. Os lugares sentados viram mesas × cadeiras.

Com **Eu escolho**, o botão **Montar estas mesas agora** monta o layout na hora, **sem gerador e sem chave**. As estruturas obrigatórias (palco, buffet...) vão pras paredes e as mesas ocupam o resto. O **Gerar layout** também respeita a escolha. Se não couber tudo, o resumo mostra quantas mesas faltaram.

### Editar a planta

| Quero | Como fazer |
|---|---|
| Mover móveis e pilares | Arraste. Eles encaixam de 5 em 5 cm e se alinham com os vizinhos. |
| Mover uma porta | Arraste. Ela só anda pela linha das paredes. |
| Escolher vários | Arraste no vazio ou use `Shift` + clique. Clique duas vezes pra escolher o bloco todo. |
| Mover com precisão | Setas (5 cm) ou `Shift` + setas (50 cm). |
| Girar, duplicar e remover | `R`, `Ctrl+D` e `Delete`. |
| Desfazer e refazer | `Ctrl+Z` e `Ctrl+Y`. |
| Aproximar e mover a planta | Rodinha do mouse e botão direito. |
| Manter algo no lugar | Selecione e trave. O novo layout é montado em volta. |

### Depois de gerar
- **Corrigir pra mim** afasta móveis, acerta as cadeiras e coloca o que falta. Não mexe no que está travado.
- **Ver outra** cria uma proposta diferente. Dá pra comparar até 5.
- **Peça uma mudança** aceita pedidos como "leve o buffet pra perto da entrada".
- **3D** mostra o salão pronto, com toalhas, pratos, palco, telão e pista. As paredes do lado da câmera ficam transparentes. Dá pra ir direto pra **Visão geral**, **De cima**, **Da entrada** e **Do palco**, ligar os números das mesas e baixar a imagem.
- **Montagem** mostra a folha da equipe, inclusive como ela fica no celular. Dá pra imprimir, baixar a imagem ou copiar o texto pro WhatsApp.

Os eventos ficam salvos só no navegador. Use **Salvar arquivo**, no topo, pra levar um evento a outro computador, e **Abrir arquivo**, em Meus eventos, pra abrir lá.

## Como funciona

1. `servidor/pedido.ts` junta as **skills**, o salão, os móveis e os maiores espaços vazios.
2. O gerador decide o que importa: onde ficam o palco, o buffet, o público e a circulação.
3. `compartilhado/montador.ts` transforma as decisões em posições exatas. Ele testa corredores e arrumações e fica com a mais organizada.
4. `compartilhado/arrumar.ts` corrige sozinho o que der, e `compartilhado/conferencia.ts` checa o resultado.
5. Se ainda houver erro, o gerador tenta outra divisão. São **no máximo 2 chamadas por geração**. Se não der certo, a tela mostra o melhor layout e o que falta corrigir.

Deixar as contas fora do gerador fez o jantar em L passar de 118 s e 25 mil tokens pra cerca de 18 s e 2,8 mil tokens.

| Pasta | O que tem |
|---|---|
| `skills/` | O que o gerador sabe sobre eventos. São textos que dá pra editar sem programar. A mudança vale na próxima geração. |
| `compartilhado/` | Medidas, montagem e checagens, usadas na tela e no servidor. |
| `servidor/` | Geração. Cada gerador fica em `provedores/`. |
| `src/` | A tela, com React, Konva (planta) e Three.js (3D). |
| `exemplos/` | Os modelos prontos. |
| `ferramentas/` | Comparação entre geradores. |

### Comparar geradores
Este comando passa os mesmos 12 eventos por um gerador e mostra acertos, tempo e, quando disponível, os tokens:

```
npm run avaliar -- haiku
npm run avaliar -- gemini casamento
```

Cada evento pode usar até 2 chamadas. Com `--salvar`, os layouts que passarem vão pra `exemplos/` e substituem os de mesmo nome.

### Testes
```
npm test
npm run typecheck
```

## Limites desta versão

- Medidas, estoque, distâncias e referências de conforto são **exemplos**. Troque pelos dados reais do hotel.
- As checagens **não substituem um responsável técnico**. Lotação, saídas de emergência e acessibilidade precisam seguir os bombeiros do estado e as normas, como a NBR 9050 e a NBR 9077.
- O 3D é ilustrativo. Use a planta e a folha pra montar.
- No celular, dá pra ver e arrastar itens, mas o desenho do salão funciona melhor no computador.
- O servidor só atende o próprio computador. **Não publique esta versão na internet**: ela não tem login.

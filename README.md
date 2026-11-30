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

### Quanto custa cada gerador
Conta feita com a média medida por geração com o Haiku 5.5 (**4.210 tokens de entrada e 1.936 de saída**, 1 chamada), preços da API da Anthropic de novembro de 2026 e **dólar a R$ 6**, sem impostos. Confira os preços antes de fechar qualquer valor.

| Gerador | Preço por milhão de tokens (entrada / saída) | Por geração | 100 gerações | 1.000 gerações |
|---|---|---:|---:|---:|
| **Montar sem gerador** (mesas escolhidas) ou modelos prontos | - | R$ 0 | R$ 0 | R$ 0 |
| Gemini grátis (`gemini`) | grátis, com limite | R$ 0 | R$ 0 | R$ 0 |
| **Claude Haiku 5.5 pela API** | US$ 0,10 / US$ 0,50 | R$ 0,008 | R$ 0,83 | R$ 8,33 |
| Claude Sonnet 5.5 pela API | US$ 2 / US$ 10 | R$ 0,17 | R$ 16,67 | R$ 166,68 |
| Claude Opus 5.5 pela API | US$ 4 / US$ 20 | R$ 0,33 | R$ 33,34 | R$ 333,36 |
| Assinatura Pro (`haiku` ou `sonnet`) | mensalidade fixa, com limite de uso | - | - | - |

- Sonnet e Opus costumam escrever mais que o Haiku, então o custo real deles tende a ser **maior** que o da tabela.
- Quando o ajuste automático não resolve, a geração faz uma segunda chamada: o máximo é o dobro.
- **Gemini grátis:** o Google pode usar o que for enviado, e o modelo às vezes fica fora do ar por excesso de uso.
- **Assinatura:** só pra teste pessoal. A Anthropic não permite usar a assinatura pra atender clientes.

Pra gastar menos:
1. **Use "Montar estas mesas agora"** quando você já sabe quantas mesas quer: não chama gerador nenhum.
2. **Prefira o Haiku**: sai uns 20 vezes mais barato que o Sonnet.
3. **Peça mudanças por texto em vez de gerar do zero**: dá pra travar o que já está bom.
4. **Lote (Batch API)** custa metade, mas a resposta pode demorar horas. Serve pra comparar geradores (`npm run avaliar`), não pra tela.
5. **Cache de prompt** cobra 10% na parte repetida (as skills), mas o pedido é curto e a economia por geração fica abaixo de 1 centavo. Só vale com muito volume.

Esta versão ainda não tem um gerador que use chave de API da Anthropic. Ele está previsto na Etapa A do [PLANO.md](PLANO.md).

## Como usar

### Importar a planta baixa
Na aba **Salão**, clique em **Importar planta baixa** e escolha o **PDF ou a imagem** (PNG, JPG) da planta.

1. **Salão.** Numa planta simples, o sistema acha o contorno do salão sozinho. Numa prancha com o prédio inteiro, ele pede pra você **arrastar um retângulo em volta do salão** e procura as paredes ali dentro. Se o salão for aberto (pro corredor, pro deck), ele usa o retângulo. Pra formatos irregulares, clique em **Contornar à mão** e clique nos cantos, um por um.

   | Quero | Como fazer |
   |---|---|
   | Aproximar e afastar | Rodinha do mouse, ou os botões + e − |
   | Mover a planta | Arraste (ou botão direito, ou espaço + arrastar) |
   | Ver a planta inteira | Botão de enquadrar, ou a tecla 0 |
   | Fechar o contorno | Clique no primeiro canto, ou Enter |
   | Apagar o último canto | Backspace |
   | Criar um canto numa parede | Duplo clique na parede |
   | Apagar um canto | Duplo clique no canto |
   | Mover um canto | Arraste o canto (Shift solta a parede reta) |
   | Desfazer e refazer | Ctrl+Z e Ctrl+Y |

2. **Tamanho.** Com `GERADOR=haiku` ou `sonnet`, a IA lê as medidas escritas na planta. Num PDF de projeto, basta digitar a **escala** (ex.: 1:125, escrita perto do título da planta). Sem nada disso, digite a largura do salão.
3. **Nome.** Digite o nome (ex.: "Restaurante Allegro") e clique em **Salvar e usar**.

O salão vai pra **Meus salões**, pronto pra escolher em outros eventos. Ao importar (ou escolher um salão salvo), os móveis do layout anterior saem, porque eram de outro salão (Ctrl+Z desfaz). A planta fica embaixo do desenho, só dentro do salão, pra você arrastar as portas e os pilares por cima. Dá pra esconder a planta ou mudar a transparência. **Salvar este salão** guarda qualquer salão, mesmo desenhado à mão. Os salões ficam só neste navegador.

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

### Saber o que falta
Se o estoque não der, o sistema diz quantas **mesas** e **cadeiras** faltam. Em **Eu escolho**, pode pedir mais mesas do que o hotel tem pra ver a diferença. No **Automático**, a falta de mesas é só um aviso e não impede de gerar. A falta de cadeiras impede.

### Escolher o espaço entre as mesas
Na aba **Evento**, escolha **Compacto**, **Confortável** (padrão) ou **Amplo**. O sistema começa pelo layout mais espaçoso e só aperta se não couber ou se as mesas ficarem desorganizadas. As distâncias mínimas são sempre respeitadas.

**Corrigir pra mim** conserta o layout da tela. Se faltarem duas mesas ou mais, ele reorganiza as mesas e mantém as estruturas e o que estiver travado. **Gerar** cria o layout inteiro de novo.

### Conversar com o assistente
Embaixo da planta fica o **Assistente**. Escreva ou fale (microfone) o que precisa, como numa conversa:

- *"Show de DJ pra 400 pessoas, palco no meio, backstage e 2 camarotes. Me recomenda o tamanho do salão."*
- *"Leve o buffet pra perto da entrada e aumente a pista."*

O assistente:
- **pergunta** o que faltar (quantas pessoas, tamanho do local...) antes de montar;
- **cria estruturas que o hotel não tem**: palco de show, mesa de DJ, backstage, camarote, área VIP, bar, pista. Elas aparecem com cor própria na planta, com "alugar", e como **fora do estoque** na lista do que vai ser usado;
- **sugere o tamanho do salão** e já desenha;
- **monta e muda o layout**. Ctrl+Z desfaz.

Pra eventos grandes, o assistente segue proporções por pessoa (ex.: 3.000 pessoas em pé pedem uns 3.000 m², uma área VIP de 300 a 450 m² e 10 a 15 bares) e separa o salão em setores.

No 3D, o palco de show tem treliça, painel de LED e refletores, a mesa de DJ fica em cima do palco, o backstage tem cortina preta e o camarote é elevado, com guarda-corpo de vidro. A câmera **Do palco** mostra o que o DJ vê.

Precisa de um gerador configurado (veja acima). A conversa fica salva neste navegador; **Nova conversa** começa do zero.

### Falar em vez de digitar
Clique no **microfone** ao lado de **O que o cliente quer** ou no **Assistente** e fale. O texto aparece no campo e você pode corrigir antes de gerar. Clique de novo pra parar.

Usa o reconhecimento de voz do próprio navegador: **não precisa de chave e não gasta tokens**. Funciona no Chrome e no Edge (no Firefox o botão não aparece). Na primeira vez, o navegador pede permissão pro microfone. Pra virar texto, o áudio vai pro serviço do navegador (Google no Chrome, Microsoft no Edge).

### Escadas, desníveis e pilares
Na aba **Salão**, em **Pilares, escadas e itens fixos**, marque o que o salão tem e que não pode receber mesa: pilar, escada, desnível (degrau ou rampa), divisória e balcão fixo. Cada tipo tem desenho próprio na planta e no 3D. Selecione na planta e puxe as alças pra mudar o tamanho. O layout gerado nunca põe móvel em cima deles.

### Evento ao ar livre
Marque **Evento ao ar livre (sem paredes)** na aba **Salão**: o 3D fica sem paredes, com céu e pórtico nas entradas, e a planta mostra só o limite da área. Combine com o piso **Grama**.

### Setores (mapa de áreas)
Na aba **Salão**, em **Setores**, dá pra marcar áreas com nome e cor por cima da planta: pista geral, VIP, camarotes, bares, backstage, entrada. Cada setor mostra a área em m². Arraste o nome pra mover e o quadradinho do canto pra mudar o tamanho. O assistente também cria setores quando monta um evento. Os setores não aparecem no 3D.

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
| Mudar o tamanho de uma peça | Selecione uma só (bar, buffet, palco, bancada, mesa retangular) e puxe as alças brancas. Vira uma variante "fora do estoque" com o tamanho novo. |
| Copiar e colar | `Ctrl+C` e `Ctrl+V` (cada colagem fica um pouco deslocada). |

### Depois de gerar
- **Corrigir pra mim** afasta móveis, acerta as cadeiras e coloca o que falta. Não mexe no que está travado.
- **Ver outra** cria uma proposta diferente. Dá pra comparar até 5.
- **Assistente** (embaixo da planta) aceita pedidos como "leve o buffet pra perto da entrada".
- **3D** mostra o salão pronto, com toalhas, pratos, palco, telão e pista. Em **Piso**, escolha madeira clara ou escura, porcelanato, mármore, carpete, concreto, granito ou grama. As paredes do lado da câmera ficam transparentes. Dá pra ir direto pra **Visão geral**, **De cima**, **Da entrada** e **Do palco**, ligar os números das mesas e baixar a imagem.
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

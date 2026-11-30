# Plano: do protótipo ao produto

Atualizado em 30/11/2026. Os preços mudam, então confira antes de fechar qualquer valor.

## 1. A proposta

> O hotel monta a proposta do evento em minutos, e a equipe recebe uma folha clara pra montar sem erro.

Quem usa:

| Pessoa | O que ganha |
|---|---|
| **Vendas ou eventos** | Responde ao cliente na hora se cabe e mostra em planta e 3D. |
| **Coordenação** | Confere passagens, lugares e estoque antes do dia. |
| **Equipe de montagem** | Recebe quantidades, medidas e checklist no celular ou no papel. |
| **Cliente do hotel** | Vê como o evento vai ficar e pede mudanças. |

## 2. O que já funciona

- Salões retos, com diagonais, curvos e redondos, com portas presas às paredes.
- 11 tipos de evento, propostas diferentes e mudanças pedidas por texto.
- Mais de 20 tipos de checagem, conforme o evento, e correção automática.
- Planta editável, 3D, folha de montagem, PDF, imagem e texto pro WhatsApp.

**O que ainda impede a venda:** não há login, os eventos ficam só no navegador, o servidor só atende o próprio computador, e as medidas e regras são exemplos.

## 3. Antes de programar mais: validar com um hotel

É a etapa mais importante e custa quase nada. Peça autorização ao hotel antes de usar dados reais.

1. **Medir 2 salões de verdade:** paredes, portas, pilares, mesas e cadeiras.
2. **Refazer 10 eventos que já aconteceram**, sem dados dos clientes, e comparar com o que foi montado.
3. **Cronometrar:** quanto tempo leva hoje e quanto leva com o sistema.
4. **Testar a folha com a equipe de montagem**, sem explicar nada. O que gerar dúvida precisa melhorar.
5. **Perguntar ao gestor** quanto tempo ou dinheiro isso economiza e quanto o hotel pagaria.

**Só siga pra etapa 4 se:**
- pelo menos 8 dos 10 layouts precisarem só de ajustes pequenos;
- montar o layout levar no máximo metade do tempo de hoje;
- a equipe conseguir montar com a folha, sem precisar de ajuda;
- pelo menos 1 hotel topar um piloto, de preferência pago.

Toda correção que se repetir vira regra numa skill ou uma checagem nova.

## 4. Etapas

Os prazos são estimativas pra 2 pessoas em meio período.

### Etapa A: piloto num hotel (3 a 4 semanas)
- [ ] Login com Supabase e convite por e-mail.
- [ ] Banco com os dados **separados por hotel** e testes que provem que um não vê os dados do outro.
- [ ] Salões e estoque salvos por hotel, sem refazer o cadastro a cada evento.
- [ ] Eventos salvos na nuvem, com histórico de versões.
- [ ] Geração pela API, com limite de uso por hotel no servidor.
- [ ] Hospedagem com HTTPS, backup, aviso de erros e um ambiente só pra testes.
- [ ] Termos de uso, política de privacidade e contrato do piloto.

### Etapa B: equipe e cliente (2 a 3 semanas)
- [ ] Perfis: administrador, eventos e montagem.
- [ ] **Link da folha de montagem** que abre sem login, só pra leitura, e que expira ou pode ser cancelado.
- [ ] Checklist compartilhado, pra coordenação acompanhar a montagem.
- [ ] Link pro cliente ver a proposta em 3D, aprovar ou pedir mudança.
- [ ] Logo e cores do hotel nos documentos.
- [ ] Aviso quando dois eventos usarem o mesmo salão ou móvel no mesmo horário.

### Etapa C: venda (3 a 4 semanas)
- [ ] Planos e cobrança mensal por um serviço de pagamento, sem guardar dados de cartão.
- [ ] Painel com eventos usados, limite e faturas.
- [ ] Página de venda com vídeo curto e teste grátis limitado.
- [ ] Implantação guiada: cadastrar os salões do hotel pode ser um serviço pago à parte.

### Depois, se os hotéis pedirem
- Importar planta (imagem, PDF ou DXF), orçamento, agenda, integração com o sistema do hotel e lista de convidados por mesa.

## 5. Como fica por dentro

```
Navegador (React)
   │ login
   ▼
Servidor (Node + Fastify) ──► API do gerador (a chave fica só no servidor)
   │ confere login, hotel, perfil e limite
   ▼
Supabase (login + banco, com acesso separado por hotel)
```

O que já ajuda:
- **Trocar o gerador é simples:** cada um é um arquivo em `servidor/provedores/`.
- **As contas não dependem do gerador:** `compartilhado/` confere tudo do mesmo jeito, no navegador e no servidor.
- **O formato dos eventos já é validado**, o que facilita guardar no banco.

Tabelas principais:

| Tabela | Guarda |
|---|---|
| `hoteis` | nome, plano, situação |
| `membros` | usuário, hotel e perfil |
| `saloes` | formato, portas, pilares, regras e lotação |
| `moveis` | medidas e estoque |
| `eventos` | dados do evento e a versão atual |
| `versoes` | cada layout salvo, quem mudou e quando |
| `geracoes` | hotel, evento, tokens, custo, tempo e resultado |
| `links` | código protegido, validade e tipo de acesso |

Todas, menos `hoteis`, guardam o código do hotel. O acesso precisa ser bloqueado **no banco (RLS) e no servidor**. Só esconder na tela não protege.

### Limite de gerações
Antes de gerar, o servidor reserva o uso **numa transação só**, pra dois cliques ao mesmo tempo não furarem o limite. Se a geração falhar, ele devolve a reserva. O servidor também precisa limitar o tamanho do pedido e os tokens, aceitar poucas gerações seguidas e ter um teto mensal total, com alerta.

## 6. Custos

### Por geração
Medidos numa rodada com 12 eventos inventados, com o Haiku 5.5 (na última, a saída foi um pouco menor): em média **4.210 tokens de entrada e 1.936 de saída** por chamada. A conta usa US$ 0,10 por milhão de tokens de entrada, US$ 0,50 por milhão de saída e **dólar a R$ 6**, sem impostos. Os tokens foram medidos pelo Claude Code. Na API, podem mudar um pouco.

| Uso por mês | 1 geração por evento | 5 por evento | 10 por evento |
|---|---:|---:|---:|
| 10 eventos | R$ 0,08 | R$ 0,42 | R$ 0,83 |
| 30 eventos | R$ 0,25 | R$ 1,25 | R$ 2,50 |
| 50 eventos | R$ 0,42 | R$ 2,08 | R$ 4,17 |
| **900 eventos (30 clientes, 1 por dia)** | **R$ 7,50** | **R$ 37,50** | **R$ 74,99** |

A tabela considera **1 chamada por geração**. Quando o ajuste automático não resolve, o sistema faz uma segunda, então o máximo é o dobro. Nas 5 rodadas com 12 eventos, isso aconteceu 1 vez em 60. Os 60 layouts passaram, em 8 a 22 segundos. Nos testes na tela, uma proposta alternativa levou 38 s. Mudanças e propostas novas também contam como geração, e podem usar mais tokens.

**Com esses números, a geração deixa de ser o maior custo.** Vão pesar mais hospedagem, suporte, vendas, impostos e implantação.

### Comparação com outras IAs (pesquisa de 30/11/2026)
Mesma conta de cima: **4.210 tokens de entrada e 1.936 de saída por geração**, dólar a R$ 6, sem impostos. Cada empresa conta tokens de um jeito e alguns modelos "pensam" mais, então os valores são uma estimativa. Os preços vieram das páginas das empresas e de comparativos; vários sites discordavam, então confira antes de fechar.

**Pagando por uso (chave de API)**

| IA e modelo | Entrada / saída (US$ por milhão) | Por geração | 1.000 gerações | Já funciona no app? |
|---|---|---:|---:|---|
| **Claude Haiku 5.5** | 0,10 / 0,50 | R$ 0,008 | R$ 8,33 | Pela assinatura, sim. Pela chave, ainda não |
| DeepSeek V4 Flash, fora do horário de pico | 0,15 / 0,60 | R$ 0,011 | R$ 10,76 | Não |
| DeepSeek V4 Flash, no pico | 0,30 / 1,20 | R$ 0,022 | R$ 21,52 | Não |
| OpenAI GPT-5.4 nano | 0,20 / 1,25 | R$ 0,020 | R$ 19,57 | Não |
| Gemini 3.8 Flash, preço até 31/12/2026 | 0,75 / 3,75 | R$ 0,063 | R$ 62,51 | Sim (`gemini`) |
| Gemini 3.8 Flash, a partir de 1/1/2027 | 1,50 / 7,50 | R$ 0,125 | R$ 125,02 | Sim (`gemini`) |
| OpenAI GPT-5.4 mini | 0,75 / 4,50 | R$ 0,071 | R$ 71,22 | Não |
| Claude Sonnet 5.5 | 2 / 10 | R$ 0,17 | R$ 166,68 | Pela assinatura, sim |
| Claude Opus 5.5 | 4 / 20 | R$ 0,33 | R$ 333,36 | Não |

- Quase todas cobram **metade no lote (Batch)**, mas a resposta pode levar horas. Não serve pra tela.
- O horário de pico da DeepSeek é de 1h às 4h e de 6h às 10h (UTC), em dias úteis. No Brasil, isso é de 22h à 1h e de 3h às 7h.
- Modelo mais barato não é garantia de economia: se ele erra o formato, o sistema chama de novo. Antes de trocar, compare com `npm run avaliar`.

**De graça (com limite)**

| Opção | Limite aproximado | Observação |
|---|---|---|
| **Montar sem gerador** no próprio app | sem limite | Só monta as mesas escolhidas, sem "pensar" o salão |
| Gemini, plano grátis do AI Studio | uns 20 pedidos por dia no 3.8 Flash (relato de usuários) | O Google pode usar o que for enviado. Já funciona no app |
| Groq | 1.000 pedidos por dia (modelo gpt-oss-120b) | Sem cartão. Modelos mudam com frequência |
| OpenRouter, modelos `:free` | 50 pedidos por dia; 1.000 depois de comprar US$ 10 em créditos | Lista de modelos grátis muda com frequência |
| Cerebras | US$ 5 de crédito por 30 dias | Pede cartão. É teste, não plano grátis |
| Mistral | não confirmado | Os sites discordam se ainda existe plano grátis da API |

Groq, OpenRouter e DeepSeek usam o mesmo formato de chamada da OpenAI, então **um gerador só** daria conta dos três. Ainda não existe no app.

**Assinaturas mensais (pra uso pessoal, não pra clientes)**

| Assinatura | Preço por mês | Liga no app? |
|---|---:|---|
| ChatGPT Plus | R$ 99,90 (Go: R$ 39,99, com anúncios) | Não |
| Google AI Pro (Gemini) | R$ 96,99 | Não. A chave do Gemini é separada da assinatura |
| Claude Pro | cerca de R$ 110 (os sites variam de R$ 92 no anual a R$ 129,90 na App Store) | Sim, pelo Claude Code (`haiku` ou `sonnet`) |

As três têm plano grátis no site e no app, mas **nenhum plano grátis de assinatura dá acesso pela API**. E nenhuma assinatura pessoal pode ser usada pra atender os clientes do produto.

### Por que não usar a assinatura num servidor
Uma assinatura pessoal, como o Claude Pro, **não pode atender os clientes do produto**, mesmo com poucos acessos. Isso viola as regras da Anthropic, e o acesso pode ser cortado sem aviso. Ela serve só pros nossos testes. Pros clientes, a API custa pouco e cobra só o uso.

A opção grátis do Gemini serve pra demonstração com dados inventados. Nela, o Google pode usar o conteúdo enviado, e os limites podem mudar.

### Custos fixos
| Item | Teste | Com clientes |
|---|---|---|
| Supabase | Grátis. **Pausa depois de 1 semana sem uso e não tem backup automático.** | Pro, a partir de US$ 25/mês (uns R$ 150), com 7 dias de backup |
| Hospedagem do servidor | Seu computador | Cotar |
| Domínio, e-mail e aviso de erros | - | Cotar |
| Taxa de pagamento e impostos | - | Confirmar com o serviço e um contador |

Não dá pra prometer um produto confiável pra hotéis no plano grátis do Supabase. Com 3 clientes, o plano Pro já sai por uns R$ 50 de cada um.

## 7. Planos e preço

Ponto de partida pra testar com os hotéis, **não uma tabela pronta**:

| | Essencial | Profissional | Completo |
|---|---:|---:|---:|
| Eventos por mês | 10 | 30 | 50 |
| Gerações por evento | 5 | 5 | 5 |
| Preço pra testar | R$ 197 | R$ 347 | R$ 497 |
| Maior custo de geração | R$ 0,83 | R$ 2,50 | R$ 4,17 |

O maior custo considera 2 chamadas em todas as gerações.

- **O evento conta uma vez**, na primeira geração que der certo. Editar à mão, 3D e folha são ilimitados.
- **Quem usa pouco paga o mesmo.** O preço cobre o serviço e a cota inteira.
- **Mês cheio:** vender pacotes de eventos extras evita perder clientes na alta temporada.
- **Cobre pelo valor, não pelos tokens.** O custo de gerar é tão baixo que o limite serve mais pra separar os planos e evitar abuso.
- **Implantação à parte:** medir e cadastrar os salões dá trabalho e também resolve a maior dificuldade de quem começa.

Conta pra cada plano:

```
preço = (custos fixos por cliente + geração + suporte + vendas + ganho) ÷ (1 − taxas e impostos)
```

## 8. Segurança, privacidade e responsabilidade

- **Aviso claro:** o sistema ajuda no planejamento, mas **não substitui um responsável técnico**. Lotação, saídas e acessibilidade seguem os bombeiros do estado e as normas, como a NBR 9077 e a NBR 9050. Os valores atuais são exemplos e precisam ser validados por um profissional.
- **LGPD:** peça só o necessário. Nome de convidados, por exemplo, não é preciso pra gerar. Defina com um advogado quem responde pelos dados, por quanto tempo eles ficam guardados e como apagar.
- **Gerador:** não envie dados pessoais. Informe no contrato quais serviços processam o conteúdo.
- **Aprendizado:** usar as correções de um hotel pra melhorar o sistema de outros exige autorização no contrato.
- **Sociedade:** combinem por escrito a parte de cada um, os custos, quem é dono do código e o que acontece se alguém sair. Vejam também se o contrato do estágio tem alguma regra sobre projetos próprios.

## 9. O que acompanhar no piloto

| Pergunta | Como medir | Meta inicial |
|---|---|---|
| Fica bom de primeira? | layouts usados só com ajustes pequenos | 80% |
| É rápido? | tempo de cada geração | 95% em até 25 s |
| É confiável? | gerações que dão certo | 98% |
| Economiza tempo? | do pedido até a proposta | metade de hoje |
| Ajuda na montagem? | dúvidas e erros por evento | cair a cada mês |
| Vale a pena? | hotéis que continuam pagando depois do piloto | 70% |

## 10. Próximos passos

1. Mostrar ao Pedro e decidir se a proposta da seção 1 faz sentido.
2. Conversar com quem cuida dos eventos no hotel, usando as perguntas da seção 3.
3. Medir um salão real e testar 3 eventos no sistema.
4. Combinar as regras da sociedade.
5. Se der certo, começar a Etapa A.

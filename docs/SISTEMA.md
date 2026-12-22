# O sistema por dentro

**Estágio 1: WhatsApp.** Este é o mapa de tudo o que o ConversaOS precisa ter para ser um sistema operacional conversacional completo: **11 áreas e 72 recursos**.

✅ já existe e tem teste (28) · 🟡 existe em parte (16) · ⬜ falta construir (28)

Nenhum recurso foi confirmado ainda em um celular de verdade pelo [roteiro no WhatsApp](../examples/whatsapp/README.md).

## Onde estamos

O **miolo** existe: o [núcleo](NUCLEO.md) recebe a mensagem, entende, pede licença, age e responde, com código próprio. Já dá para conversar com ele pelo terminal. Falta provar no celular, com áudio de verdade, e completar o que está em amarelo.

## 1. Ouvir

A pessoa fala como quiser. O sistema dá conta. *(versão 0.2)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Texto picado** | espera a pessoa terminar as cinco mensagens seguidas antes de agir |
| 🟡 | **Áudio** | transcreve com o serviço que você ligar; falta testar com áudio real |
| 🟡 | **Foto e documento** | a entrada existe; falta quem leia o arquivo |
| ⬜ | **Localização e contato** | usa como dado do pedido, sem pedir para digitar |
| ✅ | **Resposta citada** | "esse aqui" aponta para a mensagem certa |
| ⬜ | **Reação como comando** | 👍 aprova, ❌ cancela, 🔁 refaz; só quando combinado antes |
| ⬜ | **Mensagem editada ou apagada** | o pedido muda junto, se ainda der tempo |
| ✅ | **Mensagem repetida** | o WhatsApp manda duas vezes, o sistema trata uma |

## 2. Entender

O miolo do sistema: transforma fala em intenção, e intenção em trabalho. *(versão 0.2)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Ciclo da conversa** | mensagem → intenção → ação → resposta, com qualquer modelo de IA |
| 🟡 | **Perguntar só o que falta** | o modelo é instruído a fazer uma pergunta por vez |
| 🟡 | **Vários pedidos juntos** | executa em ordem; falta avisar o plano antes |
| ✅ | **Mudança de ideia** | "não, espera, é para sexta" corrige sem começar de novo |
| 🟡 | **Dúvida honesta** | o modelo pode oferecer opções para tocar; depende dele |

## 3. Mostrar

A interface nasce na hora, no formato que a escolha pede. *(versão 0.2)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Botões e listas** | a escolha volta por identificador, e a ação sai do seu servidor |
| ✅ | **Painel de progresso** | um balão só, que anda e conta a verdade |
| ✅ | **Persona** | nome, jeito e emojis em um arquivo |
| ✅ | **Modo sério** | corta a graça quando o assunto pede |
| 🟡 | **Formato automático** | escolhe entre botões e lista; falta carrossel |
| ⬜ | **Carrossel** | cartões com foto para produto, horário ou opção |
| ⬜ | **Formulário** | vários campos em uma tela só, sem sair do WhatsApp |
| ⬜ | **Resposta em áudio** | fala quando a pessoa fala, escreve quando ela escreve |
| 🟡 | **Digitando** | ligado no Baileys; falta ver no celular |
| ✅ | **Alternativa em texto** | se o botão não aparecer, responder "2" também funciona |

## 4. Trabalhar

O que faz disto um sistema, e não um chat: tarefas que vivem sozinhas. *(versão 0.3)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Ação que sobrevive à queda** | o servidor volta e sabe onde parou |
| ✅ | **Nunca faz duas vezes** | toque duplo ou reenvio cai na mesma ação |
| ⬜ | **"O que está rolando?"** | a central de tarefas, em uma mensagem |
| ⬜ | **Várias tarefas ao mesmo tempo** | cada uma com o seu balão e o seu nome |
| 🟡 | **Pausar, retomar e cancelar** | "para" cancela; falta pausar e retomar uma tarefa específica |
| ⬜ | **Desfazer** | volta atrás quando dá, e avisa antes quando não dá |
| ✅ | **Agendar e repetir** | "todo dia às 8h", "toda segunda às 8h" |
| ⬜ | **Esperar um acontecimento** | "quando o cliente responder, me chama" |

## 5. Lembrar

Conversa boa não recomeça do zero. *(versão 0.3)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| 🟡 | **Memória da conversa** | lembra as últimas mensagens; falta guardar combinados antigos |
| 🟡 | **Memória da pessoa** | guarda o que ela pede para lembrar |
| ⬜ | **Memória do negócio** | preços, horários, regras, com a fonte |
| 🟡 | **"O que você sabe de mim?"** | o modelo vê os fatos guardados; falta uma lista feita pelo sistema |
| 🟡 | **"Esquece isso"** | apaga o fato com comprovante; a conversa antiga continua no banco |

## 6. Pedir licença

Quem manda é a pessoa. *(versão 0.3)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Aprovação antes do que importa** | toda ação pergunta antes, a menos que você libere |
| ✅ | **Escolha com validade e dono** | menu vencido ou tocado por outra pessoa não vale |
| ⬜ | **Papéis** | dono, equipe e cliente podem coisas diferentes |
| ✅ | **Limites** | até R$ 100 faz, acima disso pergunta |
| ⬜ | **Segunda confirmação** | para apagar, pagar e publicar |

## 7. Fazer

Os programas do sistema. Cada um é uma peça que se encaixa. *(versão 0.4)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Contrato de ação** | qualquer serviço entra com duas funções: executar e conferir |
| ✅ | **Arquivos locais** | listas e resumos, com comprovante |
| ⬜ | **Ferramentas por MCP** | liga o que já existe no mundo da IA sem escrever tudo de novo |
| ✅ | **Ser ferramenta de outra IA** | ChatGPT, Claude e Codex leem e enviam pelo seu WhatsApp, por [MCP](../servidor/README.md) |
| ⬜ | **Agenda** | marcar, remarcar e lembrar |
| ⬜ | **Pix** | cobrar na conversa e confirmar só quando o banco confirmar |
| ⬜ | **Documentos** | criar, preencher e enviar |
| ⬜ | **Avisar outra pessoa** | sempre com aprovação |
| ⬜ | **Instalar conversando** | "liga a minha agenda" e o sistema conduz |

## 8. Dar segurança

Sem isto, ninguém solta o volante. *(versão 0.3)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Comprovante** | nada vira "pronto" sem prova |
| ✅ | **"Não sei"** | dúvida nunca vira certeza |
| ✅ | **Procurar a prova** | confere no serviço antes de confirmar |
| ⬜ | **Histórico em português** | quem pediu, quem aprovou, o que aconteceu |
| ⬜ | **Chamar uma pessoa** | passa a conversa com resumo, e a IA fica quieta |
| ✅ | **"Para"** | interrompe os envios na hora |
| 🟡 | **Defesa contra ordem escondida** | ação pede licença por padrão; falta separar texto de terceiros de forma mais forte |

## 9. Tomar iniciativa

O sistema chama quando vale a pena, e só. *(versão 0.4)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ⬜ | **Avisar o que mudou** | uma vez, com a próxima ação pronta |
| ⬜ | **Resumo do dia** | no horário que a pessoa escolher |
| ⬜ | **Horário de silêncio** | guarda para depois o que não é urgente |
| ⬜ | **Janela de 24 horas** | sabe quando pode falar e quando precisa de modelo aprovado |

## 10. Viver em grupo

A conversa de várias pessoas tem outras regras. *(versão 0.4)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Falar só quando chamado** | por menção ou resposta |
| ✅ | **Saber quem pediu** | cada pedido tem dono, e só ele aprova |
| ⬜ | **Decisão por enquete** | o grupo vota, o sistema executa |
| ⬜ | **Resumo e pendências** | quem ficou de fazer o quê |

## 11. Aguentar o tranco

O que ninguém vê e todo mundo sente. *(versão 0.2)*

| | Recurso | O que a pessoa sente |
|:---:|---|---|
| ✅ | **Teste do Comprovante** | sete situações, nota pública |
| ✅ | **Uma conversa por vez** | mensagens da mesma pessoa não se atropelam |
| 🟡 | **Cair e voltar** | retoma sem repetir ação; falta testar a reconexão no celular |
| ✅ | **Simulador** | testar uma conversa inteira sem celular |
| ⬜ | **Painel do dono** | o que está rodando, o que falhou e quanto custou |
| 🟡 | **Conexão trocável** | o núcleo não depende do WhatsApp; falta ligar a API oficial |
| 🟡 | **Servidor próprio** | sobe com um comando, com painel e HTTPS; falta provar com um número de verdade |

## A ordem

| Versão | Entrega | Está pronta quando |
|---|---|---|
| **0.2 · Conversa** | ouvir, entender, mostrar e aguentar o tranco | alguém manda um áudio com dois pedidos, muda de ideia no meio e recebe os dois certos |
| **0.3 · Trabalho** | tarefas, memória, licença e segurança | a pessoa pergunta "o que está rolando?", cancela uma tarefa, desfaz outra e nada se perde se o servidor cair |
| **0.4 · Mundo** | programas, iniciativa e grupos | marcar um horário, cobrar por Pix e lembrar no dia, sem sair da conversa |
| **1.0 · Estágio 1 completo** | tudo validado em celular real, nas duas conexões | o Teste do Comprovante dá 7 e o roteiro no WhatsApp passa inteiro |

Outros mensageiros só entram depois da 1.0. O que já fazemos agora por eles é não amarrar o miolo ao WhatsApp.

## O que cada conexão permite

Conferido na documentação da Meta em 22/12/2026. "Tem no Baileys" significa que a biblioteca oferece, não que já ligamos.

| | [API oficial](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages) | Baileys (não oficial) |
|---|---|---|
| Botões | [até 3](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-reply-buttons-messages) | funciona, mas muda conforme o aparelho |
| Lista | [até 10 linhas](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-list-messages) | funciona, mas muda conforme o aparelho |
| Editar o balão já enviado | não encontramos na documentação de envio | sim |
| "Digitando" | [sim, até 25 segundos](https://developers.facebook.com/documentation/business-messaging/whatsapp/typing-indicators) | sim |
| Formulário | [Flows](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows) | não contamos com isso |
| Pix na conversa | [mensagem de pedido](https://developers.facebook.com/documentation/business-messaging/whatsapp/payments/payments-br/overview); a confirmação vem do seu banco | código para copiar |
| Grupos | [até 8 pessoas, sem botões, só para conta oficial verificada](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups) | grupos comuns |
| Falar primeiro | só com modelo aprovado, fora da janela de 24 horas | sem essa trava, com risco de bloqueio |

Duas consequências para o projeto:

1. **O painel de um balão só depende de editar mensagem.** Na API oficial, ele precisa de outra forma: "digitando", poucos avisos e a entrega. O sistema vai perguntar à conexão o que ela sabe fazer e escolher sozinho.
2. **Assistente de IA de uso geral tem regra própria na API oficial.** No Brasil é permitido, [com cobrança por mensagem](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers) para quem a Meta classifica como provedor de IA. Essa regra já mudou várias vezes em 2026: confira antes de lançar um produto.

## O que não vamos fazer

- Disparo em massa.
- Fingir que é uma pessoa quando perguntam.
- Dizer "pronto" sem prova.

# Segurança

## Encontrou uma falha?

Não abra uma issue pública. Use **Security → Report a vulnerability** neste repositório.

## Antes de usar

- **O Baileys não é a API oficial do WhatsApp.** O WhatsApp pode restringir ou banir o número. Comece com um número de teste e nunca mande mensagem em massa ou para quem não pediu.
- **Texto do painel é público.** Não passe argumento de ferramenta, resposta bruta, chave ou dado de cliente como nome de etapa.
- **Identidade vem do seu servidor.** Conta e autor nunca saem do texto da mensagem nem do modelo de IA.
- **Os bancos SQLite guardam os argumentos das ações sem criptografia.** O arquivo nasce legível só pelo dono. Proteja o disco e não grave segredo em `args`.
- **O motor não substitui a aprovação.** Em ação que publica, cobra ou fala com terceiros, confira o ok da pessoa dentro do adaptador.

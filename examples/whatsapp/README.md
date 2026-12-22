# Validação no WhatsApp

Nove testes, um por peça do ConversaOS. A pessoa vê cada um no celular e responde se apareceu certo.

Você precisa de **dois números**: um de teste, que fala pelo ConversaOS, e outro, que responde.

> O Baileys não é a API oficial. O número de teste pode ser restringido pelo WhatsApp: não use o seu principal.

```bash
cd examples/whatsapp
npm install
npm start
```

1. Leia o QR code com o celular do número de teste.
2. Do outro WhatsApp, mande para ele o código que aparece no terminal, como `validar 1234`.
3. Siga a conversa.

O programa só responde à conversa que mandou o código. O resultado fica em `work/resultado.json`. Ao terminar, apague a pasta `work/` e remova o aparelho em **Aparelhos conectados**.

## Converse com o assistente

Depois de `npm install` nesta pasta, escolha a IA e ligue:

```bash
CONVERSAOS_URL=http://localhost:11434/v1 CONVERSAOS_MODELO=qwen3 npm run assistente
```

Leia o QR code com o número de teste. De outro WhatsApp, mande o código `entrar 000000` que aparecer na tela. Quem não mandar o código não recebe resposta e não é gravado.

Para ouvir áudio, informe também `CONVERSAOS_MODELO_AUDIO`, se a sua IA tiver transcrição. As conversas ficam na pasta `work`, que o git ignora, e vão para a IA escolhida.

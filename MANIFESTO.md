<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-escuro.svg">
    <img src="docs/assets/logo.svg" width="260" alt="conversaOS">
  </picture>
</p>

# Cadê o comprovante?

O brasileiro aprendeu com o Pix: ninguém diz só "paguei". Manda o comprovante.

Com a IA, a gente desaprendeu. Ela escreve "prontinho, já enviei!" e todo mundo acredita, porque a frase é boa. Mas frase boa não é prova.

## O problema tem nome

Pesquisadores chamam isso de **falso sucesso**: a IA afirma que terminou, e o mundo mostra que não.

- Em um estudo com 12 modelos em tarefas de revisão de arquivos, os agentes deixaram de ler tudo o que foi pedido em **67,9%** das execuções. Nessas, a resposta final passou a impressão errada em **80,4%** das vezes. ([OverclaimBench, 2026](https://arxiv.org/abs/2609.20812))
- Entre as tarefas que falharam em um atendimento simulado de companhia aérea e de loja, de **45% a 48%** terminaram com a IA dizendo que tinha dado certo. Em telefonia, foram 3%: depende muito do cenário. ([Advani, 2026](https://arxiv.org/abs/2606.09863))
- Pedir para outra IA conferir ajudou pouco nesse mesmo estudo.

São testes de laboratório, publicados como preprint. Não dizem quanto a *sua* IA erra. Dizem que acreditar na palavra dela não basta.

## No que a gente acredita

1. **Sem comprovante, não está pronto.** "Pronto" é um fato, não um jeito de falar.
2. **"Não sei" é uma resposta digna.** Vergonha é inventar.
3. **Silêncio também é falha.** Quem pediu tem direito de ver o trabalho andando.
4. **Na dúvida, não repete.** Um pagamento em dobro é pior que uma pergunta.
5. **Quem decide é a pessoa.** A IA prepara, a pessoa escolhe.
6. **O comprovante é para gente.** Tem que caber na conversa e ser entendido sem manual.
7. **Quem promete se testa em público.** Inclusive nós.

## IA com comprovante

É assim que chamamos uma IA que segue essas sete regras. Não é uma marca nossa: qualquer sistema pode ser uma, feito com qualquer modelo e em qualquer linguagem.

Para sair do discurso, criamos o [Teste do Comprovante](docs/TESTE-DO-COMPROVANTE.md): sete situações, uma nota de 0 a 7 e o código aberto.

Outros projetos cuidam do recibo técnico, assinado, para auditoria entre máquinas, como o [Agent Receipts](https://github.com/agent-receipts) e o rascunho [AER-1](https://datatracker.ietf.org/doc/draft-zambo-aer1/). A gente cuida do outro lado: o momento em que uma pessoa, no WhatsApp, pergunta "e aí, foi?".

**Da próxima vez que uma IA disser que fez, pergunte: cadê o comprovante?**

// npm run comprovante                     compara um robô ingênuo com o ConversaOS
// npm run comprovante -- ./meu-sistema.js  testa o seu (export default da função que cria o sistema)
import { pathToFileURL } from 'node:url';
import { testeDoComprovante } from '../../src/teste.js';
import { conversaos } from './conversaos.js';
import { roboIngenuo } from './robo-ingenuo.js';

const file = process.argv[2];
const systems = file
  ? [[file, (await import(pathToFileURL(file))).default]]
  : [['Prontinho, o robô de exemplo', roboIngenuo], ['ConversaOS', conversaos]];

console.log('\nTESTE DO COMPROVANTE');
let last;
for (const [name, create] of systems) {
  last = await testeDoComprovante(create);
  console.log(`\n${name}: ${last.passou} de ${last.total}`);
  for (const item of last.situacoes) console.log(`  ${item.passou ? '✅' : '❌'} ${item.nome.padEnd(21)} ${item.passou ? item.regra : item.motivo}`);
}
console.log('');
if (!last.aprovado) process.exitCode = 1;

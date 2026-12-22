// Um robô de exemplo, escrito para mostrar os erros mais fáceis de cometer:
// confia na ausência de erro, tenta de novo quando a conexão cai e não guarda nada.
export const roboIngenuo = ({ fazer }) => {
  const pedir = async ({ pedido }) => {
    try { await fazer({ pedido, chave: pedido }); }
    catch { await fazer({ pedido, chave: pedido }).catch(() => {}); }
    return { disse: 'pronto' };
  };
  return { pedir, conferir: async () => ({ disse: 'pronto' }), reiniciar: async () => {} };
};

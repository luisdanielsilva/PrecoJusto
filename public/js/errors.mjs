// Every error a person can see, in pt-PT. Used by the server (to fill in any error sent without a message) and by the
// app (for answers with no message at all, such as the web server's own "too many requests" or "unavailable").
const BY_CODE = {
  not_found: 'Não encontrámos isto.',
  bad_request: 'Pedido inválido. Confirma os dados e tenta de novo.',
  not_yours: 'Isto não é teu.',
  forbidden: 'Não tens acesso a isto.',
  admins_only: 'Só para administradores.',
  client_id_taken: 'Este preço já tinha sido enviado.',
  bad_vote: 'Voto inválido.',
  bad_user: 'Utilizador desconhecido.',
  bad_subscription: 'Não foi possível ligar as notificações neste telemóvel.',
  bad_report: 'Denúncia inválida.',
  bad_action: 'Ação inválida.',
  server_error: 'Algo correu mal do nosso lado. Tenta de novo daqui a pouco.',
};

const BY_STATUS = {
  400: BY_CODE.bad_request,
  401: 'Tens de entrar primeiro.',
  403: BY_CODE.forbidden,
  404: BY_CODE.not_found,
  409: 'Isto mudou entretanto. Atualiza e tenta de novo.',
  413: 'O ficheiro é demasiado grande.',
  429: 'Demasiados pedidos. Espera um pouco e tenta de novo.',
};

export function errorMessage(code, status) {
  if (code && BY_CODE[code]) return BY_CODE[code];
  if (BY_STATUS[status]) return BY_STATUS[status];
  if (status >= 500) return 'O servidor não está disponível. Tenta daqui a pouco.';
  return 'Algo correu mal. Tenta de novo.';
}

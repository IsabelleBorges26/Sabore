window.authErrorMessage = (error) => {
  const messages = {
    email_not_confirmed: 'Abra o e-mail de confirmação do Saboré e clique no link para ativar sua conta. Depois, entre novamente.',
    invalid_credentials: 'E-mail ou senha incorretos. Confira os dados digitados.',
    over_email_send_rate_limit: 'O serviço atingiu o limite temporário de envio de e-mails. Aguarde a liberação do limite antes de tentar novamente.',
    over_request_rate_limit: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
    email_address_invalid: 'Informe um endereço de e-mail válido.',
    email_address_not_authorized: 'O envio para este endereço não está liberado pelo serviço de e-mail. A equipe do Saboré precisa configurar o envio de confirmações.',
    weak_password: 'Escolha uma senha mais forte, com pelo menos 8 caracteres.',
    user_already_exists: 'Já existe uma conta com esse e-mail. Entre com sua senha.',
    otp_expired: 'O link de confirmação expirou ou já foi usado. Tente entrar ou solicite outro link.'
  };
  if (messages[error?.code]) return messages[error.code];
  if (error?.status === 429) return messages.over_request_rate_limit;
  if (/sending (?:confirmation|recovery|magic link) email|error sending email/i.test(error?.message || '')) {
    return 'O serviço de e-mail não conseguiu enviar a mensagem. O cadastro não pôde concluir essa etapa. A equipe do Saboré precisa verificar o serviço de envio.';
  }
  if (error?.status >= 500) return 'O serviço de autenticação está com uma falha. Tente novamente mais tarde.';
  if (/email not confirmed/i.test(error?.message || '')) return messages.email_not_confirmed;
  if (/invalid login credentials/i.test(error?.message || '')) return messages.invalid_credentials;
  return 'Não foi possível concluir a solicitação. Verifique sua conexão e tente novamente.';
};

window.bindConfirmationResend = (button, getEmail, message) => {
  let availableAt = 0;
  button.addEventListener('click', async () => {
    if (button.disabled || Date.now() < availableAt) return;
    const email = getEmail().trim();
    if (!email) {
      message.textContent = 'Preencha seu e-mail para receber o link de confirmação.';
      message.hidden = false;
      return;
    }
    button.disabled = true;
    message.hidden = false;
    message.textContent = 'Solicitando o link de confirmação...';
    try {
      const { error } = await window.supabaseClient.auth.resend({
        type: 'signup', email,
        options: { emailRedirectTo: `${window.location.origin}/login/index.html` }
      });
      if (error) throw error;
      message.textContent = 'Solicitação recebida. Confira a caixa de entrada e o spam. Abra a mensagem mais recente do Saboré e clique no link para ativar a conta.';
      availableAt = Date.now() + 60000;
      button.textContent = 'Aguarde 1 minuto para reenviar';
      window.setTimeout(() => {
        button.disabled = false;
        button.textContent = 'Reenviar link de confirmação';
      }, 60000);
    } catch (error) {
      message.textContent = window.authErrorMessage(error);
      button.disabled = false;
    }
  });
};

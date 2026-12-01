const pendingEmail = sessionStorage.getItem('sabore_pending_email') || '';
const pendingPassword = sessionStorage.getItem('sabore_pending_password') || '';
const client = window.supabaseClient;
const statusText = document.getElementById('confirmation-status');
const resend = document.getElementById('resend-confirmation');
const openAccount = document.getElementById('open-account');
document.getElementById('pending-email').textContent = pendingEmail || 'seu endereço de e-mail';
resend.hidden = !pendingEmail;
window.bindConfirmationResend(resend, () => pendingEmail, document.getElementById('confirmation-message'));
let checking = false;
let confirmedSession = null;

const enterAccount = async (session) => {
  api.setToken(session.access_token);
  api.setUser(await api.get('/usuarios/perfil'));
  localStorage.setItem('sabore_onboarding_pending', 'true');
  sessionStorage.removeItem('sabore_pending_email');
  sessionStorage.removeItem('sabore_pending_password');
  window.location.replace('../Dashboard/home/index.html');
};

const onConfirmed = async (session) => {
  confirmedSession = session;
  clearInterval(poll);
  statusText.textContent = 'E-mail confirmado! Entrando automaticamente na sua conta...';
  document.getElementById('confirmation-title').textContent = 'Tudo pronto para começar';
  document.getElementById('pending-instructions').hidden = true;
  document.querySelector('.form-greeting').textContent = 'Bem-vindo ao Saboré';
  resend.hidden = true;
  openAccount.hidden = false;
  openAccount.disabled = true;
  try {
    await enterAccount(session);
  } catch {
    statusText.textContent = 'E-mail confirmado! Clique abaixo para entrar na sua conta.';
    openAccount.disabled = false;
  }
};

const checkConfirmation = async () => {
  if (checking || confirmedSession || !client) return;
  checking = true;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session) {
      const result = await client.auth.getUser();
      if (result.error) throw result.error;
      const user = result.data.user;
      if (user?.email_confirmed_at && (!pendingEmail || user.email?.toLowerCase() === pendingEmail.toLowerCase())) {
        await onConfirmed(data.session);
        return;
      }
    }

    if (pendingEmail && pendingPassword) {
      const signInResult = await client.auth.signInWithPassword({
        email: pendingEmail,
        password: pendingPassword
      });
      if (signInResult.data?.session) {
        await onConfirmed(signInResult.data.session);
        return;
      }
      if (signInResult.error && signInResult.error.code !== 'email_not_confirmed' && !/email not confirmed/i.test(signInResult.error.message || '')) {
        throw signInResult.error;
      }
    }
  } catch {
    statusText.textContent = 'Aguardando confirmação do e-mail... Você também pode entrar com sua senha após confirmar.';
  } finally {
    checking = false;
  }
};

openAccount.addEventListener('click', async () => {
  if (!confirmedSession) return;
  openAccount.disabled = true;
  try {
    await enterAccount(confirmedSession);
  } catch {
    statusText.textContent = 'Seu e-mail está confirmado, mas não foi possível abrir sua conta agora. Tente novamente.';
    openAccount.disabled = false;
  }
});

const poll = window.setInterval(() => { if (!document.hidden) checkConfirmation(); }, 2000);
window.addEventListener('focus', checkConfirmation);
checkConfirmation();

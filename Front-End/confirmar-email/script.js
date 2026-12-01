const pendingEmail = sessionStorage.getItem('sabore_pending_email') || '';
const client = window.supabaseClient;
const statusText = document.getElementById('confirmation-status');
const resend = document.getElementById('resend-confirmation');
const openAccount = document.getElementById('open-account');
document.getElementById('pending-email').textContent = pendingEmail || 'seu endereço de e-mail';
resend.hidden = !pendingEmail;
window.bindConfirmationResend(resend, () => pendingEmail, document.getElementById('confirmation-message'));
let checking = false;
let confirmedSession = null;
const checkConfirmation = async () => {
  if (checking || confirmedSession || !client) return;
  checking = true;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data.session) return;
    const result = await client.auth.getUser();
    if (result.error) throw result.error;
    const user = result.data.user;
    if (!user?.email_confirmed_at || (pendingEmail && user.email?.toLowerCase() !== pendingEmail.toLowerCase())) return;
    confirmedSession = data.session;
    statusText.textContent = 'E-mail confirmado! Sua conta está pronta.';
    document.getElementById('confirmation-title').textContent = 'Tudo pronto para começar';
    document.getElementById('pending-instructions').hidden = true;
    document.querySelector('.form-greeting').textContent = 'Bem-vindo ao Saboré';
    resend.hidden = true;
    openAccount.hidden = false;
    clearInterval(poll);
  } catch {
    statusText.textContent = 'Não foi possível verificar a confirmação agora. Vamos tentar novamente. Você também pode entrar com sua senha após confirmar o e-mail.';
  } finally { checking = false; }
};
openAccount.addEventListener('click', async () => {
  if (!confirmedSession) return;
  openAccount.disabled = true;
  try {
    api.setToken(confirmedSession.access_token);
    api.setUser(await api.get('/usuarios/perfil'));
    sessionStorage.removeItem('sabore_pending_email');
    window.location.replace('/Dashboard/home/index.html');
  } catch {
    statusText.textContent = 'Seu e-mail está confirmado, mas não foi possível abrir sua conta agora. Tente novamente.';
    openAccount.disabled = false;
  }
});
const poll = window.setInterval(() => { if (!document.hidden) checkConfirmation(); }, 5000);
window.addEventListener('focus', checkConfirmation);
checkConfirmation();

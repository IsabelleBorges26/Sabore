const customCursor = document.createElement('div');
customCursor.className = 'custom-cursor';
document.body.appendChild(customCursor);
document.addEventListener('mousemove', (e) => {
  customCursor.style.left = e.clientX + 'px';
  customCursor.style.top = e.clientY + 'px';
});

function updateCursorHoverListeners() {
  document.querySelectorAll('a, button, input, select, textarea, [role="button"]').forEach((element) => {
    if (element.dataset.cursorBound) return;
    element.dataset.cursorBound = 'true';
    element.addEventListener('mouseenter', () => customCursor.classList.add('hover'));
    element.addEventListener('mouseleave', () => customCursor.classList.remove('hover'));
  });
}
updateCursorHoverListeners();

const authClient = window.supabaseClient;
const btnCadastro = document.getElementById('btnCadastro');
const btnGoogle = document.querySelector('.btn-social');
const passwordInput = document.getElementById('senha');
const toggleBtn = document.getElementById('togglePassword');
const defaultGoogleButton = '<img src="../assets/branding/Logo Google.png" alt="Google" class="social-icon-img"> Google';

const finishAuthentication = async (session) => {
  api.setToken(session.access_token);
  const user = await api.get('/usuarios/perfil');
  api.setUser(user);
  localStorage.setItem('sabore_onboarding_pending', 'true');
  window.location.replace('/Dashboard/home/index.html');
};

const getRedirectUrl = () => `${window.location.origin}/login/index.html`;

if (toggleBtn && passwordInput) {
  toggleBtn.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    toggleBtn.innerHTML = isPassword
      ? '<i class="fa-solid fa-eye-slash" aria-hidden="true"></i>'
      : '<i class="fa-solid fa-eye" aria-hidden="true"></i>';
  });
}

const strengthIndicator = document.getElementById('strengthIndicator');
const bars = ['bar1', 'bar2', 'bar3', 'bar4'].map((id) => document.getElementById(id));
const strengthLabel = document.getElementById('strengthLabel');
if (passwordInput) {
  passwordInput.addEventListener('input', () => {
    const password = passwordInput.value;
    strengthIndicator.style.display = password ? 'flex' : 'none';
    const score = Math.min(4, [password.length >= 8, password.length >= 12, /[A-Z]/.test(password), /[0-9]/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length);
    const label = score < 2 ? 'Fraca' : score < 4 ? 'Média' : 'Forte';
    bars.forEach((bar, index) => bar.className = `strength-bar${index < score ? (score < 2 ? ' weak' : score < 4 ? ' medium' : ' strong') : ''}`);
    strengthLabel.textContent = label;
  });
}

const formCadastro = document.getElementById('formCadastro');
const existingAccount = document.getElementById('signup-existing');
const showExistingAccount = () => {
  existingAccount.hidden = false;
  btnCadastro.textContent = 'Criar conta grátis';
  btnCadastro.disabled = false;
};
const handleCadastroSubmit = async (e) => {
  if (e) e.preventDefault();
  const nome = document.getElementById('nome').value.trim();
  const email = document.getElementById('email').value.trim();
  const password = passwordInput.value;
  if (!nome || !email || !password) return alert('Por favor, preencha todos os campos.');
  if (!document.getElementById('terms').checked) return alert('Você precisa aceitar os Termos de Uso e Política de Privacidade.');
  if (!authClient) return alert(window.SABORE_SUPABASE_CONFIG_ERROR || 'Supabase Auth não inicializado. Atualize a página e tente novamente.');

  btnCadastro.textContent = 'Criando conta...';
  btnCadastro.disabled = true;
  existingAccount.hidden = true;
  try {
    const { data, error } = await authClient.auth.signUp({
      email,
      password,
      options: { data: { full_name: nome }, emailRedirectTo: getRedirectUrl() }
    });
    if (error) {
      if (['user_already_exists', 'email_exists'].includes(error.code) || /user already registered/i.test(error.message || '')) {
        showExistingAccount();
        return;
      }
      throw error;
    }
    if (data.session) return await finishAuthentication(data.session);
    if (!data.user) throw new Error('Não foi possível concluir o cadastro. Tente novamente.');
    // Supabase can obscure a repeated signup with a user containing no identities.
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      showExistingAccount();
      return;
    }
    sessionStorage.setItem('sabore_pending_email', email);
    sessionStorage.setItem('sabore_pending_password', password);
    localStorage.setItem('sabore_onboarding_pending', 'true');
    window.location.replace('../confirmar-email/index.html');
  } catch (error) {
    alert(window.authErrorMessage(error));
    btnCadastro.textContent = 'Criar conta grátis';
    btnCadastro.disabled = false;
  }
};

if (formCadastro) {
  formCadastro.addEventListener('submit', handleCadastroSubmit);
} else if (btnCadastro) {
  btnCadastro.addEventListener('click', handleCadastroSubmit);
}

if (btnGoogle) {
  btnGoogle.addEventListener('click', async () => {
    if (!authClient) return alert(window.SABORE_SUPABASE_CONFIG_ERROR || 'Supabase Auth não inicializado. Atualize a página e tente novamente.');
    btnGoogle.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Conectando...';
    btnGoogle.disabled = true;
    const { error } = await authClient.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: getRedirectUrl() } });
    if (error) {
      alert(window.authErrorMessage(error));
      btnGoogle.innerHTML = defaultGoogleButton;
      btnGoogle.disabled = false;
    }
  });
}

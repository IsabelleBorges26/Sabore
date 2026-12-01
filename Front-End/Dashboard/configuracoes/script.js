document.addEventListener('DOMContentLoaded', () => {
  const user = api.getUser();
  if (!user) {
    window.location.href = "../../login/index.html";
    return;
  }
  const savedAvatar = user.foto || null;
  if (savedAvatar) {
    const userAvatars = document.querySelectorAll('.user-avatar, .large-user-avatar');
    userAvatars.forEach(img => img.src = savedAvatar);
  }
  let userState = {
    isPro: false
  };
  const savedName = user.nome || '';
  const savedEmail = user.email || '';
  const nameInput = document.getElementById('profile-name');
  const emailInput = document.getElementById('profile-email');
  if (nameInput) nameInput.value = savedName;
  if (emailInput) emailInput.value = savedEmail;
  const navUserName = document.querySelector('.user-name');
  if (navUserName && savedName) {
    api.renderUserName(navUserName, { ...user, nome: savedName });
  }
  const savedNotifDaily = localStorage.getItem('sabore_notif_daily') !== 'false';
  const notifDailyToggle = document.getElementById('notif-daily');
  if (notifDailyToggle) {
    notifDailyToggle.checked = savedNotifDaily;
  }
  const savedNotifWeekly = localStorage.getItem('sabore_notif_weekly') === 'true';
  const notifWeeklyToggle = document.getElementById('notif-weekly');
  if (notifWeeklyToggle) {
    notifWeeklyToggle.checked = savedNotifWeekly;
  }
  const customCursor = document.createElement('div');
  customCursor.className = 'custom-cursor';
  document.body.appendChild(customCursor);
  document.addEventListener('mousemove', (e) => {
    customCursor.style.left = e.clientX + 'px';
    customCursor.style.top = e.clientY + 'px';
  });
  function updateCursorHoverListeners() {
    const interactives = document.querySelectorAll('a, button, input, select, textarea, [role="button"], option, .custom-checkbox-wrap, .switch-toggle');
    interactives.forEach(el => {
      if (el.dataset.cursorBound) return;
      el.dataset.cursorBound = 'true';
      el.addEventListener('mouseenter', () => customCursor.classList.add('hover'));
      el.addEventListener('mouseleave', () => customCursor.classList.remove('hover'));
    });
  }
  updateCursorHoverListeners();
  setInterval(updateCursorHoverListeners, 1000);
  document.addEventListener('mouseleave', () => {
    customCursor.style.display = 'none';
  });
  document.addEventListener('mouseenter', () => {
    customCursor.style.display = 'block';
  });
  function updatePlanUI() {
    const navbarPlanTag = document.getElementById('navbar-plan-tag');
    if (userState.isPro) {
      if (navbarPlanTag) {
        navbarPlanTag.textContent = 'PRO';
        navbarPlanTag.className = 'user-plan-tag pro';
      }
    } else {
      if (navbarPlanTag) {
        navbarPlanTag.textContent = 'Gratuito';
        navbarPlanTag.className = 'user-plan-tag free';
      }
    }
  }
  userState.isPro = user.plano === 'PRO';
  updatePlanUI();
  const mobileToggle = document.getElementById('mobile-toggle');
  const sidebar = document.querySelector('.sidebar');
  if (mobileToggle && sidebar) {
    mobileToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      sidebar.classList.toggle('active');
    });
    document.addEventListener('click', (e) => {
      if (!sidebar.contains(e.target) && !mobileToggle.contains(e.target)) {
        sidebar.classList.remove('active');
      }
    });
  }
  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('open');
  }
  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('open');
  }
  const modals = document.querySelectorAll('.modal-overlay');
  modals.forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('open');
      }
    });
  });
  const closeTriggers = [
    { btn: 'close-notif-modal', modal: 'notifications-modal' }
  ];
  closeTriggers.forEach(trigger => {
    const btn = document.getElementById(trigger.btn);
    if (btn) {
      btn.addEventListener('click', () => closeModal(trigger.modal));
    }
  });
  const notifBtn = document.getElementById('notifications-btn');
  if (notifBtn) {
    notifBtn.addEventListener('click', () => {
      openModal('notifications-modal');
      const badge = notifBtn.querySelector('.badge-dot');
      if (badge) badge.style.display = 'none';
    });
  }
  const proMenuLink = document.querySelector('[data-target="pro"]');
  if (proMenuLink) {
    proMenuLink.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '../ranking/index.html';
    });
  }
  function showToast(message) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `
      <span class="toast-icon"><i class="fa-solid fa-circle-check"></i></span>
      <span>${message}</span>
    `;
    container.appendChild(toast);
    updateCursorHoverListeners();
    setTimeout(() => {
      toast.classList.add('removing');
      toast.addEventListener('animationend', () => {
        toast.remove();
      });
    }, 3000);
  }
  const currentPasswordInput = document.getElementById('current-password');
  const newPasswordInput = document.getElementById('new-password');
  const saveBtn = document.getElementById('btn-save-settings');
  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const newName = nameInput ? nameInput.value.trim() : '';
      const newEmail = emailInput ? emailInput.value.trim() : '';
      const currentPassword = currentPasswordInput ? currentPasswordInput.value : '';
      const newPassword = newPasswordInput ? newPasswordInput.value : '';

      if (!newName || !newEmail) {
        showToast('Nome e e-mail são obrigatórios.');
        return;
      }

      const wantsPasswordChange = Boolean(currentPassword || newPassword);
      if (wantsPasswordChange) {
        if (!currentPassword) {
          showToast('Informe sua senha atual para alterar a senha.');
          return;
        }
        if (newPassword.length < 8) {
          showToast('A nova senha deve ter no mínimo 8 caracteres.');
          return;
        }
      }

      saveBtn.disabled = true;
      try {
        if (wantsPasswordChange) {
          const client = window.supabaseClient;
          if (!client) {
            throw new Error('Serviço de autenticação indisponível no momento.');
          }
          const verify = await client.auth.signInWithPassword({
            email: user.email || newEmail,
            password: currentPassword
          });
          if (verify.error) {
            throw new Error('Senha atual incorreta.');
          }
          const passUpdate = await client.auth.updateUser({ password: newPassword });
          if (passUpdate.error) {
            throw new Error(passUpdate.error.message || 'Não foi possível atualizar a senha.');
          }
          if (verify.data?.session?.access_token) {
            api.setToken(verify.data.session.access_token);
          }
        }

        const payload = { nome: newName, email: newEmail };
        if (wantsPasswordChange) payload.senha = newPassword;

        const updatedUser = await api.put(`/usuarios/atualizar/${user.id}`, payload);
        api.setUser(updatedUser);
        if (navUserName) api.renderUserName(navUserName, updatedUser);
        if (notifDailyToggle) localStorage.setItem('sabore_notif_daily', notifDailyToggle.checked ? 'true' : 'false');
        if (notifWeeklyToggle) localStorage.setItem('sabore_notif_weekly', notifWeeklyToggle.checked ? 'true' : 'false');
        if (currentPasswordInput) currentPasswordInput.value = '';
        if (newPasswordInput) newPasswordInput.value = '';
        showToast(wantsPasswordChange ? 'Perfil e senha atualizados com sucesso!' : 'Perfil atualizado no banco de dados.');
      } catch (err) {
        showToast(`Não foi possível salvar: ${err.message}`);
      } finally {
        saveBtn.disabled = false;
      }
    });
  }
  const resetCacheBtn = document.getElementById('btn-reset-cache');
  if (resetCacheBtn) {
    resetCacheBtn.addEventListener('click', () => {
      const confirmReset = confirm('Deseja realmente limpar todos os seus dados locais?\n\nIsso irá apagar sua foto de perfil customizada, seu nome editado e as preferências culinárias salvas neste navegador.');
      if (confirmReset) {
        localStorage.removeItem('sabore_user_name');
        localStorage.removeItem('sabore_user_email');

        alert('Dados locais limpos com sucesso!');
        location.reload();
      }
    });
  }
  const logoutSettingsBtn = document.getElementById('btn-logout-settings');
  if (logoutSettingsBtn) {
    logoutSettingsBtn.addEventListener('click', () => {
      if (confirm("Deseja realmente sair da sua conta?")) {
        api.clearSession();
        window.location.href = '../../login/index.html';
      }
    });
  }
  const deleteAccountBtn = document.getElementById('btn-delete-account');
  if (deleteAccountBtn) {
    deleteAccountBtn.addEventListener('click', () => {
      const confirmDelete = confirm('Tem certeza absoluta de que deseja desativar sua conta?\n\nEsta ação é irreversível e você perderá o acesso a todas as suas receitas e livros salvos.');
      if (confirmDelete) {
        alert('Sua conta foi desativada temporariamente. Redirecionando para a página inicial...');
        location.href = '../../inicial/index.html';
      }
    });
  }
  const profileTrigger = document.getElementById('profile-dropdown-trigger');
  if (profileTrigger) {
    profileTrigger.addEventListener('click', () => {
      window.location.href = '../perfil/index.html';
    });
  }
});

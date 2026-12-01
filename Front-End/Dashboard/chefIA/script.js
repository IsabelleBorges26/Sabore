document.addEventListener('DOMContentLoaded', () => {
  let userState = {
    isPro: false,
    selectedRecipeToSave: null,
    geladeiraIngredients: [],
    books: []
  };
  const customCursor = document.createElement('div');
  customCursor.className = 'custom-cursor';
  document.body.appendChild(customCursor);
  document.addEventListener('mousemove', (e) => {
    customCursor.style.left = e.clientX + 'px';
    customCursor.style.top = e.clientY + 'px';
  });
  function updateCursorHoverListeners() {
    const interactives = document.querySelectorAll('a, button, input, select, textarea, [role="button"], option, .prompt-chip-btn, .ingredient-tag-chip, .save-book-option-item');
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
  userState.isPro = false; 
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
    { btn: 'close-save-modal', modal: 'save-to-book-modal' },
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
  const settingsBtn = document.getElementById('settings-btn');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      window.location.href = '../configuracoes/index.html';
    });
  }
  const profileTrigger = document.getElementById('profile-dropdown-trigger');
  if (profileTrigger) {
    profileTrigger.addEventListener('click', () => {
      window.location.href = '../perfil/index.html';
    });
  }
  const proMenuLink = document.querySelector('[data-target="pro"]');
  if (proMenuLink) {
    proMenuLink.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = '../ranking/index.html';
    });
  }
  const geladeiraTagsContainer = document.getElementById('geladeira-tags-cloud');
  const geladeiraInput = document.getElementById('geladeira-input');
  const btnAddGeladeiraTag = document.getElementById('btn-add-geladeira-tag');
  function renderGeladeiraTags() {
    if (!geladeiraTagsContainer) return;
    geladeiraTagsContainer.innerHTML = '';
    userState.geladeiraIngredients.forEach(ing => {
      const chip = document.createElement('span');
      chip.className = 'ingredient-tag-chip';
      chip.innerHTML = `
        ${ing}
        <button class="btn-remove-tag"><i class="fa-solid fa-xmark"></i></button>
      `;
      chip.querySelector('.btn-remove-tag').addEventListener('click', () => {
        removeGeladeiraTag(ing);
      });
      geladeiraTagsContainer.appendChild(chip);
    });
    updateCursorHoverListeners();
  }
  async function addGeladeiraTag() {
    if (!geladeiraInput) return;
    let text = geladeiraInput.value.trim();
    if (!text) return;
    text = text.charAt(0).toUpperCase() + text.slice(1);
    try {
      await api.post("/ingredientes-disponiveis/cadastrar", { nome: text });
      if (!userState.geladeiraIngredients.includes(text)) {
        userState.geladeiraIngredients.push(text);
        renderGeladeiraTags();
      }
      geladeiraInput.value = '';
    } catch (err) {
      alert("Erro ao adicionar ingrediente: " + err.message);
    }
  }
  async function removeGeladeiraTag(name) {
    try {
      await api.delete(`/ingredientes-disponiveis/excluir/${name}`);
      userState.geladeiraIngredients = userState.geladeiraIngredients.filter(t => t !== name);
      renderGeladeiraTags();
    } catch (err) {
      alert("Erro ao remover ingrediente: " + err.message);
    }
  }
  if (btnAddGeladeiraTag && geladeiraInput) {
    btnAddGeladeiraTag.addEventListener('click', addGeladeiraTag);
    geladeiraInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addGeladeiraTag();
      }
    });
  }
  const chatMessagesContainer = document.getElementById('chat-messages-container');
  const chatTextarea = document.getElementById('chat-textarea');
  const chatSendBtn = document.getElementById('chat-send-btn');
  const clearChatBtn = document.getElementById('clear-chat-btn');
  const typingIndicator = document.getElementById('typing-indicator');
  const difficultyPrefEl = document.getElementById('chef-difficulty-select');
  const servingsPrefEl = document.getElementById('chef-servings-select');
  const dietPrefKeys = ['vegan', 'vegetarian', 'gluten', 'lactose', 'lowcarb', 'keto'];
  if (difficultyPrefEl) {
    difficultyPrefEl.value = localStorage.getItem('sabore_ai_difficulty') || 'medium';
    difficultyPrefEl.addEventListener('change', () => {
      localStorage.setItem('sabore_ai_difficulty', difficultyPrefEl.value);
    });
  }
  if (servingsPrefEl) {
    servingsPrefEl.value = localStorage.getItem('sabore_ai_servings') || '2';
    servingsPrefEl.addEventListener('change', () => {
      localStorage.setItem('sabore_ai_servings', servingsPrefEl.value);
    });
  }
  dietPrefKeys.forEach(dietKey => {
    const cb = document.getElementById(`diet-${dietKey}`);
    if (cb) {
      cb.checked = localStorage.getItem(`sabore_diet_${dietKey}`) === 'true';
      cb.addEventListener('change', () => {
        localStorage.setItem(`sabore_diet_${dietKey}`, cb.checked ? 'true' : 'false');
      });
    }
  });
  const user = api.getUser();
  const userName = user ? user.nome.split(' ')[0] : 'Davi';
  const chatStorageKey = user ? `sabore_chat_history_${user.id}` : 'sabore_chat_history_guest';
  function saveMessageToLocalStorage(msg) {
    try {
      const history = JSON.parse(localStorage.getItem(chatStorageKey) || '[]');
      history.push(msg);
      localStorage.setItem(chatStorageKey, JSON.stringify(history));
    } catch (e) {
      console.error("Erro ao salvar mensagem no localStorage:", e);
    }
  }
  function clearChatHistory() {
    try {
      localStorage.removeItem(chatStorageKey);
    } catch (e) {
      console.error("Erro ao limpar histórico no localStorage:", e);
    }
  }
  function buildRecipeCardHtml(recipe, fallbackDiff, fallbackCat) {
    const title = recipe.title || 'Receita do Chef IA';
    const time = recipe.time || 30;
    const diff = recipe.difficulty || fallbackDiff || 'Médio';
    const category = recipe.category || fallbackCat || 'Chef IA';
    const ingredientsLines = (recipe.ingredients || []).map(i => `<li>${parseInlineMarkdown(i)}</li>`).join('');
    const stepsLines = (recipe.steps || []).map(st => `<li>${parseInlineMarkdown(st)}</li>`).join('');
    const rawDescription = recipe.description || '';
    const formattedDescription = parseMarkdown(rawDescription);
    const descriptionSection = rawDescription ? `<div class="chat-recipe-description">${formattedDescription}</div>` : '';
    return `
      <div class="chat-recipe-card">
        <div class="chat-recipe-header">
          <h4>${parseInlineMarkdown(title)}</h4>
          <div class="chat-recipe-meta">
            <span><i class="fa-regular fa-clock"></i> ${time} min</span>
            <span><i class="fa-solid fa-gauge-simple"></i> ${parseInlineMarkdown(diff)}</span>
            <span><i class="fa-solid fa-utensils"></i> ${parseInlineMarkdown(category)}</span>
          </div>
        </div>
        ${descriptionSection}
        <div class="chat-recipe-section">
          <h5>Ingredientes</h5>
          <ul>${ingredientsLines}</ul>
        </div>
        <div class="chat-recipe-section">
          <h5>Modo de Preparo</h5>
          <ol>${stepsLines}</ol>
        </div>
        <button class="btn-chat-save-recipe" type="button">
          <i class="fa-solid fa-folder-plus"></i> Salvar esta Receita
        </button>
      </div>
    `;
  }
  function bindRecipeCardSaveButtons(container, recipesList, fallbackDiff, fallbackCat) {
    const buttons = container.querySelectorAll('.btn-chat-save-recipe');
    buttons.forEach((btn, idx) => {
      const r = recipesList[idx];
      if (!r) return;
      btn.addEventListener('click', () => {
        userState.selectedRecipeToSave = {
          title: r.title,
          time: r.time || 30,
          difficulty: r.difficulty || fallbackDiff || 'Médio',
          category: r.category || fallbackCat || 'Chef IA',
          ingredients: r.ingredients || [],
          steps: r.steps || [],
          description: r.description || ''
        };
        renderBookSaveOptions();
        openModal('save-to-book-modal');
      });
    });
  }
  function renderMessage(msg) {
    if (!chatMessagesContainer) return;
    const bubble = document.createElement('div');
    bubble.className = `message-bubble ${msg.sender}`;
    if (msg.sender === 'user') {
      bubble.innerHTML = `
        <div class="bubble-content">
          <p>${msg.text}</p>
        </div>
        <span class="message-time">${msg.time}</span>
      `;
      chatMessagesContainer.appendChild(bubble);
    } else { // assistant
      if (msg.isRecipe) {
        const recipesList = Array.isArray(msg.recipes) && msg.recipes.length ? msg.recipes : (msg.recipe ? [msg.recipe] : []);
        const intro = msg.message ? parseMarkdown(msg.message) : (recipesList.length > 1 ? '<p>Com certeza! Aqui estão as receitas completas que você escolheu:</p>' : '<p>Com certeza! Elaborei uma receita especial com base no seu pedido:</p>');
        const cardsHtml = recipesList.map(r => buildRecipeCardHtml(r)).join('');
        bubble.innerHTML = `
          <div class="bubble-content">
            ${intro}
            ${cardsHtml}
          </div>
          <span class="message-time">${msg.time}</span>
        `;
        chatMessagesContainer.appendChild(bubble);
        bindRecipeCardSaveButtons(bubble, recipesList);
      } else {
        const rawMessage = msg.message || '';
        const formattedMessage = parseMarkdown(rawMessage);
        bubble.innerHTML = `
          <div class="bubble-content">
            <div>${formattedMessage}</div>
          </div>
          <span class="message-time">${msg.time}</span>
        `;
        chatMessagesContainer.appendChild(bubble);
      }
    }
  }
  function loadChatHistory() {
    if (!chatMessagesContainer) return;
    try {
      const history = JSON.parse(localStorage.getItem(chatStorageKey) || '[]');
      if (history.length > 0) {
        chatMessagesContainer.innerHTML = '';
        history.forEach(renderMessage);
      } else {
        chatMessagesContainer.innerHTML = `
          <div class="message-bubble assistant">
            <div class="bubble-content">
              <p>Olá, ${userName}! Sou o seu <strong>Chef Saboré IA</strong> pessoal.</p>
              <p>Estou pronto para ajudar você na cozinha. Você pode me dizer quais ingredientes tem na geladeira, pedir uma receita específica ou tirar dúvidas sobre técnicas culinárias. Como posso te ajudar hoje?</p>
            </div>
            <span class="message-time">agora</span>
          </div>
        `;
      }
      scrollToBottom();
      updateCursorHoverListeners();
    } catch (e) {
      console.error("Erro ao carregar histórico do localStorage:", e);
    }
  }
  if (chatSendBtn && chatTextarea) {
    chatSendBtn.addEventListener('click', () => {
      const msgText = chatTextarea.value.trim();
      if (!msgText) return;
      handleUserMessage(msgText);
    });
    chatTextarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const msgText = chatTextarea.value.trim();
        if (!msgText) return;
        handleUserMessage(msgText);
      }
    });
  }
  const promptBtns = document.querySelectorAll('.prompt-chip-btn');
  promptBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const promptText = btn.dataset.prompt;
      handleUserMessage(promptText);
    });
  });
  if (clearChatBtn && chatMessagesContainer) {
    clearChatBtn.addEventListener('click', () => {
      if (confirm('Deseja limpar o histórico da conversa com o Chef IA?')) {
        clearChatHistory();
        chatMessagesContainer.innerHTML = `
          <div class="message-bubble assistant">
            <div class="bubble-content">
              <p>Olá, ${userName}! Histórico limpo. Como posso ajudar você na cozinha hoje?</p>
            </div>
            <span class="message-time">agora</span>
          </div>
        `;
        updateCursorHoverListeners();
      }
    });
  }
  function buildConversationHistory(limit = 10) {
    try {
      const stored = JSON.parse(localStorage.getItem(chatStorageKey) || '[]');
      return stored.slice(-limit).map(item => {
        if (item.sender === 'user') {
          return { role: 'user', content: String(item.text || '') };
        }
        if (item.isRecipe && item.recipe) {
          return {
            role: 'assistant',
            content: `Receita sugerida: ${item.recipe.title}. Ingredientes: ${(item.recipe.ingredients || []).join(', ')}.`
          };
        }
        return { role: 'assistant', content: String(item.message || '') };
      }).filter(m => m.content.trim());
    } catch {
      return [];
    }
  }
  async function handleUserMessage(msgText) {
    const recentHistory = buildConversationHistory(10);
    const timeStr = getCurrentTimeFormatted();
    saveMessageToLocalStorage({
      sender: "user",
      text: msgText,
      time: timeStr
    });
    const userBubble = document.createElement('div');
    userBubble.className = 'message-bubble user';
    userBubble.innerHTML = `
      <div class="bubble-content">
        <p>${msgText}</p>
      </div>
      <span class="message-time">${timeStr}</span>
    `;
    chatMessagesContainer.appendChild(userBubble);
    chatTextarea.value = '';
    scrollToBottom();
    if (typingIndicator) typingIndicator.classList.remove('hidden');
    try {
      const restrictionSelect = document.getElementById('chef-restriction-select');
      const difficultySelect = document.getElementById('chef-difficulty-select');
      const diet = restrictionSelect ? restrictionSelect.value : 'none';
      const difficultyMap = {
        'all': 'Qualquer',
        'easy': 'Fácil',
        'medium': 'Médio',
        'hard': 'Difícil'
      };
      const difficulty = difficultySelect ? difficultyMap[difficultySelect.value] : 'Fácil';
      const activeDiets = [];
      if (localStorage.getItem('sabore_diet_vegan') === 'true') activeDiets.push('Vegano');
      if (localStorage.getItem('sabore_diet_vegetarian') === 'true') activeDiets.push('Vegetariano');
      if (localStorage.getItem('sabore_diet_gluten') === 'true') activeDiets.push('Sem Glúten');
      if (localStorage.getItem('sabore_diet_lactose') === 'true') activeDiets.push('Sem Lactose');
      if (localStorage.getItem('sabore_diet_lowcarb') === 'true') activeDiets.push('Low Carb');
      if (localStorage.getItem('sabore_diet_keto') === 'true') activeDiets.push('Cetogênica');
      const userBio = localStorage.getItem('sabore_user_bio') || '';
      const userPrefs = localStorage.getItem('sabore_user_preferences') ? JSON.parse(localStorage.getItem('sabore_user_preferences')) : [];
      const servings = localStorage.getItem('sabore_ai_servings') || '2';
      const responseRecipe = await api.post("/ia/gerar", {
        prompt: msgText,
        ingredients: userState.geladeiraIngredients.join(", "),
        maxTime: 45,
        diet: diet !== 'none' ? diet : (activeDiets.length > 0 ? activeDiets.join(', ') : 'none'),
        difficulty: difficulty,
        servings: servings,
        userBio: userBio,
        userPrefs: userPrefs.join(', '),
        history: recentHistory
      });
      if (typingIndicator) typingIndicator.classList.add('hidden');
      const assistantBubble = document.createElement('div');
      assistantBubble.className = 'message-bubble assistant';
      if (responseRecipe.isRecipe) {
        const fallbackCat = diet !== 'none' ? diet : 'Chef IA';
        const recipesList = Array.isArray(responseRecipe.recipes) && responseRecipe.recipes.length
          ? responseRecipe.recipes.map(r => ({
              title: r.title,
              time: r.time || 30,
              difficulty: r.difficulty || difficulty,
              category: r.category || fallbackCat,
              ingredients: r.ingredients || [],
              steps: r.steps || [],
              description: r.description || ''
            }))
          : [{
              title: responseRecipe.title,
              time: responseRecipe.time || 30,
              difficulty: responseRecipe.difficulty || difficulty,
              category: responseRecipe.category || fallbackCat,
              ingredients: responseRecipe.ingredients || [],
              steps: responseRecipe.steps || [],
              description: responseRecipe.description || ''
            }];
        const nowTime = getCurrentTimeFormatted();
        saveMessageToLocalStorage({
          sender: "assistant",
          isRecipe: true,
          message: responseRecipe.message || '',
          recipes: recipesList,
          recipe: recipesList[0],
          time: nowTime
        });
        const intro = responseRecipe.message
          ? parseMarkdown(responseRecipe.message)
          : (recipesList.length > 1 ? '<p>Com certeza! Aqui estão as receitas completas que você escolheu:</p>' : '<p>Com certeza! Elaborei uma receita especial com base no seu pedido:</p>');
        const cardsHtml = recipesList.map(r => buildRecipeCardHtml(r, difficulty, fallbackCat)).join('');
        assistantBubble.innerHTML = `
          <div class="bubble-content">
            ${intro}
            ${cardsHtml}
          </div>
          <span class="message-time">${nowTime}</span>
        `;
        chatMessagesContainer.appendChild(assistantBubble);
        bindRecipeCardSaveButtons(assistantBubble, recipesList, difficulty, fallbackCat);
      } else {
        const rawMessage = responseRecipe.message || '';
        const formattedMessage = parseMarkdown(rawMessage);
        saveMessageToLocalStorage({
          sender: "assistant",
          isRecipe: false,
          message: rawMessage,
          time: getCurrentTimeFormatted()
        });
        assistantBubble.innerHTML = `
          <div class="bubble-content">
            <div>${formattedMessage}</div>
          </div>
          <span class="message-time">${getCurrentTimeFormatted()}</span>
        `;
        chatMessagesContainer.appendChild(assistantBubble);
      }
      scrollToBottom();
      updateCursorHoverListeners();
    } catch (err) {
      if (typingIndicator) typingIndicator.classList.add('hidden');
      const errorBubble = document.createElement('div');
      errorBubble.className = 'message-bubble assistant';
      errorBubble.innerHTML = `
        <div class="bubble-content">
          <p>Desculpe, tive um problema ao gerar a receita: ${err.message}</p>
        </div>
        <span class="message-time">${getCurrentTimeFormatted()}</span>
      `;
      chatMessagesContainer.appendChild(errorBubble);
      scrollToBottom();
    }
  }
  function scrollToBottom() {
    if (chatMessagesContainer) {
      chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
    }
  }
  function getCurrentTimeFormatted() {
    const now = new Date();
    const hrs = String(now.getHours()).padStart(2, '0');
    const mins = String(now.getMinutes()).padStart(2, '0');
    return hrs + ':' + mins;
  }
  const saveOptionsContainer = document.getElementById('save-book-options-container');
  function renderBookSaveOptions() {
    if (!saveOptionsContainer) return;
    saveOptionsContainer.innerHTML = '';
    userState.books.forEach(book => {
      const item = document.createElement('div');
      item.className = 'save-book-option-item';
      item.innerHTML = `
        <div class="save-book-info">
          <div class="save-book-icon"><i class="${book.emoji}"></i></div>
          <div class="save-book-meta">
            <h4>${book.title}</h4>
            <p>${book.count} receitas</p>
          </div>
        </div>
        <button class="btn-select-save-book">Salvar</button>
      `;
      item.querySelector('.btn-select-save-book').addEventListener('click', async () => {
        if (!userState.selectedRecipeToSave) return;
        try {
          await api.post("/receitas/cadastrar", {
            titulo: userState.selectedRecipeToSave.title,
            descricao: userState.selectedRecipeToSave.description,
            tempoPreparo: userState.selectedRecipeToSave.time,
            modoPreparo: userState.selectedRecipeToSave.steps.join("\n"),
            dificuldade: userState.selectedRecipeToSave.difficulty,
            criadaPorIA: true,
            ingredientes: userState.selectedRecipeToSave.ingredients,
            categorias: [userState.selectedRecipeToSave.category],
            livroId: book.id,
            publica: false
          });
          book.count += 1;
          closeModal('save-to-book-modal');
          alert('Receita "' + userState.selectedRecipeToSave.title + '" salva com sucesso no livro "' + book.title + '"!');
        } catch (err) {
          alert("Erro ao salvar receita no livro: " + err.message);
        }
      });
      saveOptionsContainer.appendChild(item);
    });
    updateCursorHoverListeners();
  }
  async function loadInitialData() {
    const user = api.getUser();
    if (!user) {
      window.location.href = "../../login/index.html";
      return;
    }
    const navAvatar = document.querySelector('.user-avatar');
    if (navAvatar && user.foto) navAvatar.src = user.foto;
    const navName = document.querySelector('.user-name');
    if (navName) navName.textContent = user.nome;
    try {
      const profileData = await api.get("/usuarios/perfil");
      userState.isPro = profileData.plano === "PRO";
      updatePlanUI();
      const despensa = await api.get("/ingredientes-disponiveis/listar");
      userState.geladeiraIngredients = despensa;
      renderGeladeiraTags();
      const books = await api.get("/livros/listar");
      userState.books = books.map(b => ({
        id: b.id,
        title: b.titulo,
        count: b._count.receitas,
        emoji: b.emoji || 'fa-solid fa-book',
        tag: b.tag
      }));
    } catch (err) {
    }
  }
  function parseInlineMarkdown(text) {
    if (!text) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');
  }
  function parseMarkdown(text) {
    if (!text) return '';
    const lines = String(text).split('\n');
    let inTable = false;
    let inList = false;
    let listType = null;
    let tableHtml = '';
    const result = [];
    for (let line of lines) {
      const cleanLine = line.trim();
      if (cleanLine.startsWith('|')) {
        if (inList) {
          result.push(`</${listType}>`);
          inList = false;
          listType = null;
        }
        const cells = cleanLine.split('|').map(c => c.trim()).filter((c, i, a) => i > 0 && i < a.length - 1);
        if (cells.length > 0) {
          const isSeparator = cells.every(c => c.match(/^-+$/));
          if (isSeparator) continue;
          if (!inTable) {
            inTable = true;
            tableHtml = '<table class="nutritional-table">';
          }
          tableHtml += '<tr>' + cells.map(c => `<td>${parseInlineMarkdown(c)}</td>`).join('') + '</tr>';
        }
        continue;
      }
      if (inTable) {
        inTable = false;
        tableHtml += '</table>';
        result.push(tableHtml);
        tableHtml = '';
      }
      if (/^[-*_]{3,}$/.test(cleanLine)) {
        if (inList) {
          result.push(`</${listType}>`);
          inList = false;
          listType = null;
        }
        result.push('<hr class="chat-divider">');
        continue;
      }
      const headingMatch = cleanLine.match(/^#{1,6}\s+(.*)/);
      if (headingMatch) {
        if (inList) {
          result.push(`</${listType}>`);
          inList = false;
          listType = null;
        }
        result.push(`<h4 class="chat-heading">${parseInlineMarkdown(headingMatch[1])}</h4>`);
        continue;
      }
      const bulletMatch = cleanLine.match(/^[\*\-\u2022]\s+(.*)/);
      const orderedMatch = cleanLine.match(/^(\d+)\.\s+(.*)/);
      if (bulletMatch) {
        if (inList && listType !== 'ul') {
          result.push(`</${listType}>`);
          inList = false;
        }
        if (!inList) {
          inList = true;
          listType = 'ul';
          result.push('<ul class="chat-list">');
        }
        result.push(`<li>${parseInlineMarkdown(bulletMatch[1])}</li>`);
      } else if (orderedMatch) {
        if (inList && listType !== 'ol') {
          result.push(`</${listType}>`);
          inList = false;
        }
        if (!inList) {
          inList = true;
          listType = 'ol';
          result.push('<ol class="chat-list">');
        }
        result.push(`<li>${parseInlineMarkdown(orderedMatch[2])}</li>`);
      } else {
        if (inList) {
          result.push(`</${listType}>`);
          inList = false;
          listType = null;
        }
        if (cleanLine === '') {
          result.push('<div class="chat-spacer"></div>');
        } else {
          result.push(`<p class="chat-paragraph">${parseInlineMarkdown(cleanLine)}</p>`);
        }
      }
    }
    if (inTable) {
      tableHtml += '</table>';
      result.push(tableHtml);
    }
    if (inList) {
      result.push(`</${listType}>`);
    }
    return result.join('\n');
  }
  loadInitialData();
  loadChatHistory();
});

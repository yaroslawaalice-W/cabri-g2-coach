(function () {
  const STORAGE_KEYS = {
    PROGRESS: "cabri_progress_v1",
    SETTINGS: "cabri_settings_v1",
    CHAT: "cabri_chat_v1"
  };

  const DEFAULT_SETTINGS = {
    apiKey: "",
    model: "gemini-4-hydrogen",
    ghRepo: "yaroslawaalice-W/cabri-g2-coach",
    ghToken: ""
  };

  let progress = loadJson(STORAGE_KEYS.PROGRESS, structuredClone(window.CABRI_DATA.DEFAULT_PROGRESS));
  let settings = loadJson(STORAGE_KEYS.SETTINGS, { ...DEFAULT_SETTINGS });
  if (!settings.model || settings.model.startsWith("gemini-2.5")) {
    settings.model = DEFAULT_SETTINGS.model;
    saveJson(STORAGE_KEYS.SETTINGS, settings);
  }
  let chatHistory = loadJson(STORAGE_KEYS.CHAT, []);
  let isBusy = false;

  const els = {
    statusSubtitle: document.getElementById("statusSubtitle"),
    setupBanner: document.getElementById("setupBanner"),
    goToSettingsBtn: document.getElementById("goToSettingsBtn"),
    newSessionBtn: document.getElementById("newSessionBtn"),
    tabs: document.querySelectorAll(".tab"),
    panels: document.querySelectorAll(".tab-panel"),
    quickActions: document.getElementById("quickActions"),
    chatFeed: document.getElementById("chatFeed"),
    chatForm: document.getElementById("chatForm"),
    chatInput: document.getElementById("chatInput"),
    sendBtn: document.getElementById("sendBtn"),
    syncBadge: document.getElementById("syncBadge"),
    statNextDay: document.getElementById("statNextDay"),
    statCompletedCount: document.getElementById("statCompletedCount"),
    statQuizCount: document.getElementById("statQuizCount"),
    completedDaysList: document.getElementById("completedDaysList"),
    weakSpotsList: document.getElementById("weakSpotsList"),
    quizHistoryList: document.getElementById("quizHistoryList"),
    pullGithubBtn: document.getElementById("pullGithubBtn"),
    pushGithubBtn: document.getElementById("pushGithubBtn"),
    exportJsonBtn: document.getElementById("exportJsonBtn"),
    importJsonBtn: document.getElementById("importJsonBtn"),
    apiKeyInput: document.getElementById("apiKeyInput"),
    modelSelect: document.getElementById("modelSelect"),
    refreshModelsBtn: document.getElementById("refreshModelsBtn"),
    ghRepoInput: document.getElementById("ghRepoInput"),
    ghTokenInput: document.getElementById("ghTokenInput"),
    saveSettingsBtn: document.getElementById("saveSettingsBtn"),
    settingsSavedMsg: document.getElementById("settingsSavedMsg")
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function init() {
    bindEvents();
    populateSettingsForm();
    renderProgressUI();
    renderChat();
    updateBanner();
    if (settings.ghToken && settings.ghRepo) {
      pullFromGithub(true);
    }
  }

  function bindEvents() {
    els.tabs.forEach((tab) => {
      tab.addEventListener("click", () => switchTab(tab.dataset.tab));
    });

    els.goToSettingsBtn.addEventListener("click", () => switchTab("settings"));

    els.newSessionBtn.addEventListener("click", () => {
      chatHistory = [];
      saveJson(STORAGE_KEYS.CHAT, chatHistory);
      renderChat();
    });

    els.quickActions.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-prompt]");
      if (!btn || isBusy) return;
      let prompt = btn.dataset.prompt;
      if (prompt === "completed current day") {
        prompt = `completed day ${progress.next_day}`;
      }
      sendUserMessage(prompt);
    });

    els.chatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = els.chatInput.value.trim();
      if (!text || isBusy) return;
      els.chatInput.value = "";
      autoResizeInput();
      sendUserMessage(text);
    });

    els.chatInput.addEventListener("input", autoResizeInput);
    els.refreshModelsBtn.addEventListener("click", refreshAvailableModels);

    els.saveSettingsBtn.addEventListener("click", () => {
      settings = {
        apiKey: els.apiKeyInput.value.trim(),
        model: els.modelSelect.value,
        ghRepo: els.ghRepoInput.value.trim() || DEFAULT_SETTINGS.ghRepo,
        ghToken: els.ghTokenInput.value.trim()
      };
      saveJson(STORAGE_KEYS.SETTINGS, settings);
      updateBanner();
      renderProgressUI();
      els.settingsSavedMsg.classList.remove("hidden");
      setTimeout(() => els.settingsSavedMsg.classList.add("hidden"), 2200);
    });

    els.pullGithubBtn.addEventListener("click", () => pullFromGithub(false));
    els.pushGithubBtn.addEventListener("click", () => pushToGithub(false));

    els.exportJsonBtn.addEventListener("click", async () => {
      const text = JSON.stringify(progress, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        alert("Progress JSON copied to clipboard.");
      } catch {
        prompt("Copy your progress JSON:", text);
      }
    });

    els.importJsonBtn.addEventListener("click", () => {
      const raw = prompt("Paste progress_log.json contents:");
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed.completed_days) || typeof parsed.next_day !== "number") {
          throw new Error("Invalid schema");
        }
        progress = parsed;
        saveJson(STORAGE_KEYS.PROGRESS, progress);
        renderProgressUI();
        alert("Progress imported.");
      } catch {
        alert("Invalid JSON format. Nothing changed.");
      }
    });
  }

  async function refreshAvailableModels() {
    const key = els.apiKeyInput.value.trim() || settings.apiKey;
    if (!key) {
      alert("Enter your Gemini API key first.");
      return;
    }
    els.refreshModelsBtn.disabled = true;
    els.refreshModelsBtn.textContent = "Loading models...";
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);

      const models = (data.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && m.name.includes("gemini"))
        .map((m) => ({
          id: m.name.replace(/^models\//, ""),
          label: m.displayName || m.name.replace(/^models\//, "")
        }));

      if (models.length === 0) throw new Error("No Gemini models found for this key.");

      const current = els.modelSelect.value;
      els.modelSelect.innerHTML = "";
      models.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = `${m.label} (${m.id})`;
        els.modelSelect.appendChild(opt);
      });

      const preferred = models.find((m) => m.id === current) || models.find((m) => m.id.includes("hydrogen")) || models[0];
      els.modelSelect.value = preferred.id;
      alert(`Loaded ${models.length} models. Selected: ${preferred.id}`);
    } catch (err) {
      alert(`Could not load models: ${err.message}`);
    } finally {
      els.refreshModelsBtn.disabled = false;
      els.refreshModelsBtn.textContent = "Refresh Available Models from Key";
    }
  }

  function autoResizeInput() {
    els.chatInput.style.height = "auto";
    els.chatInput.style.height = Math.min(els.chatInput.scrollHeight, 120) + "px";
  }

  function switchTab(name) {
    els.tabs.forEach((t) => {
      const active = t.dataset.tab === name;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    els.panels.forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${name}`);
    });
  }

  function populateSettingsForm() {
    els.apiKeyInput.value = settings.apiKey || "";
    const targetModel = settings.model || DEFAULT_SETTINGS.model;
    if (![...els.modelSelect.options].some((o) => o.value === targetModel)) {
      const opt = document.createElement("option");
      opt.value = targetModel;
      opt.textContent = targetModel;
      els.modelSelect.appendChild(opt);
    }
    els.modelSelect.value = targetModel;
    els.ghRepoInput.value = settings.ghRepo || DEFAULT_SETTINGS.ghRepo;
    els.ghTokenInput.value = settings.ghToken || "";
  }

  function updateBanner() {
    els.setupBanner.classList.toggle("hidden", Boolean(settings.apiKey));
  }

  function renderProgressUI() {
    els.statusSubtitle.textContent = `EHLE • Day ${progress.next_day} Next`;
    els.statNextDay.textContent = String(progress.next_day);
    els.statCompletedCount.textContent = `${progress.completed_days.length} / 37`;
    els.statQuizCount.textContent = String((progress.quiz_history || []).length);
    els.completedDaysList.textContent =
      "Completed days: " + (progress.completed_days.length ? progress.completed_days.join(", ") : "None yet");

    const completeBtn = els.quickActions.querySelector('[data-prompt="completed current day"]');
    if (completeBtn) {
      completeBtn.textContent = `Complete Day ${progress.next_day}`;
    }

    els.syncBadge.textContent = settings.ghToken ? "Local + GitHub Sync" : "Saved Locally";

    els.weakSpotsList.innerHTML = "";
    (progress.weak_spots_to_drill || []).forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      els.weakSpotsList.appendChild(li);
    });

    els.quizHistoryList.innerHTML = "";
    (progress.quiz_history || []).slice().reverse().forEach((q) => {
      const li = document.createElement("li");
      li.innerHTML = `<strong>${escapeHtml(q.score)}</strong> — ${escapeHtml(q.topic)}`;
      els.quizHistoryList.appendChild(li);
    });
  }

  function renderChat() {
    els.chatFeed.innerHTML = "";
    if (chatHistory.length === 0) {
      const note = document.createElement("div");
      note.className = "msg system-note";
      note.textContent = `Fresh session ready (Day ${progress.next_day} loaded). Tap "Today's Lesson" or start a quiz.`;
      els.chatFeed.appendChild(note);
      return;
    }

    chatHistory.forEach((m, idx) => {
      appendMessageEl(m, idx);
    });
    scrollToBottom();
  }

  function appendMessageEl(msgObj, msgIndex) {
    const div = document.createElement("div");
    div.className = `msg ${msgObj.role}`;
    if (msgObj.role === "user") {
      div.textContent = msgObj.text;
    } else if (msgObj.quiz) {
      renderInteractiveQuiz(div, msgObj, msgIndex);
    } else {
      div.innerHTML = renderMarkdown(msgObj.text);
      if (msgObj.progressSaved) {
        const badge = document.createElement("div");
        badge.className = "progress-pill";
        badge.textContent = msgObj.progressSaved;
        div.appendChild(badge);
      }
    }
    els.chatFeed.appendChild(div);
    return div;
  }

  function renderInteractiveQuiz(container, msgObj, msgIndex) {
    const quiz = msgObj.quiz;
    const answers = quiz.answers || (quiz.answers = {});
    const total = quiz.questions.length;

    const answeredCount = quiz.questions.filter((q, idx) => Boolean(answers[String(idx)])).length;
    const correctCount = quiz.questions.filter((q, idx) => answers[String(idx)] === q.correct).length;

    container.innerHTML = "";

    const header = document.createElement("div");
    header.className = "quiz-header";
    header.innerHTML = `
      <span class="quiz-title">${escapeHtml(quiz.topic || "Cabri G2 Quiz")}</span>
      <span class="quiz-score-pill">${answeredCount}/${total} answered • ${correctCount} correct</span>
    `;
    container.appendChild(header);

    quiz.questions.forEach((q, qIdx) => {
      const qDiv = document.createElement("div");
      qDiv.className = "quiz-question";

      const stem = document.createElement("div");
      stem.className = "quiz-stem";
      stem.textContent = `${qIdx + 1}. ${q.stem}`;
      qDiv.appendChild(stem);

      const optsWrap = document.createElement("div");
      optsWrap.className = "quiz-options";

      const chosen = answers[String(qIdx)];
      const isAnswered = Boolean(chosen);

      ["A", "B", "C", "D"].forEach((key) => {
        if (!q.options?.[key]) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quiz-option";
        btn.disabled = isAnswered;

        if (isAnswered) {
          if (key === q.correct) {
            btn.classList.add("correct");
          } else if (key === chosen) {
            btn.classList.add("wrong");
          }
        }

        btn.innerHTML = `<span class="opt-key">${key}.</span><span>${escapeHtml(q.options[key])}</span>`;
        btn.addEventListener("click", () => handleQuizAnswer(container, msgObj, msgIndex, qIdx, key));
        optsWrap.appendChild(btn);
      });

      qDiv.appendChild(optsWrap);

      if (isAnswered) {
        const isRight = chosen === q.correct;
        const exp = document.createElement("div");
        exp.className = `quiz-explanation ${isRight ? "is-correct" : "is-wrong"}`;
        exp.innerHTML = `<strong>${isRight ? "Correct!" : `Incorrect (Answer: ${escapeHtml(q.correct)})`}</strong><br>${formatInline(escapeHtml(q.explanation || ""))}`;
        qDiv.appendChild(exp);
      }

      container.appendChild(qDiv);
    });

    if (answeredCount === total && total > 0) {
      const summary = document.createElement("div");
      summary.className = "quiz-summary";
      summary.textContent = `Quiz Complete: ${correctCount} / ${total} (${Math.round((correctCount / total) * 100)}%)`;
      container.appendChild(summary);
    }

    if (msgObj.progressSaved) {
      const badge = document.createElement("div");
      badge.className = "progress-pill";
      badge.textContent = msgObj.progressSaved;
      container.appendChild(badge);
    }
  }

  async function handleQuizAnswer(container, msgObj, msgIndex, qIdx, chosenKey) {
    const quiz = msgObj.quiz;
    quiz.answers = quiz.answers || {};
    const qKey = String(qIdx);
    if (quiz.answers[qKey]) return;

    quiz.answers[qKey] = chosenKey;

    const total = quiz.questions.length;
    const answeredCount = quiz.questions.filter((q, idx) => Boolean(quiz.answers[String(idx)])).length;

    if (answeredCount === total && !quiz.completed) {
      quiz.completed = true;
      const correctCount = quiz.questions.filter((q, idx) => quiz.answers[String(idx)] === q.correct).length;
      const missedConcepts = quiz.questions
        .filter((q, idx) => quiz.answers[String(idx)] !== q.correct && q.concept)
        .map((q) => q.concept);

      progress.quiz_history = progress.quiz_history || [];
      progress.quiz_history.push({
        topic: quiz.topic || "Cabri G2 Quiz",
        score: `${correctCount}/${total}`
      });

      progress.weak_spots_to_drill = progress.weak_spots_to_drill || [];
      missedConcepts.forEach((c) => {
        if (!progress.weak_spots_to_drill.includes(c)) {
          progress.weak_spots_to_drill.push(c);
        }
      });

      saveJson(STORAGE_KEYS.PROGRESS, progress);
      renderProgressUI();

      let note = `Score saved (${correctCount}/${total})`;
      if (settings.ghToken && settings.ghRepo) {
        const synced = await pushToGithub(true);
        if (synced) note += " • Synced to GitHub";
      }
      msgObj.progressSaved = note;
    }

    if (msgIndex >= 0) {
      chatHistory[msgIndex] = msgObj;
      saveJson(STORAGE_KEYS.CHAT, chatHistory);
    }
    renderInteractiveQuiz(container, msgObj, msgIndex);
  }

  function scrollToBottom() {
    els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
  }

  function buildSystemPrompt() {
    return [
      window.CABRI_DATA.SKILL_INSTRUCTIONS,
      "\n---\n## Pilot & Aircraft Data\n",
      window.CABRI_DATA.PILOT_AND_AIRCRAFT_DATA,
      "\n---\n## Current Progress JSON (Live State)\n```json\n",
      JSON.stringify(progress, null, 2),
      "\n```"
    ].join("\n");
  }

  async function callGeminiWithRetry(primaryModel, payload, loadingEl) {
    const modelsToTry = primaryModel === "gemini-4-hydrogen"
      ? ["gemini-4-hydrogen", "gemini-3.8-flash"]
      : [primaryModel];

    let lastError = null;
    for (const model of modelsToTry) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (res.ok) return data;

        const msg = data.error?.message || `HTTP ${res.status}`;
        lastError = new Error(msg);
        const isTransient = res.status === 503 || res.status === 429 || /high demand|overloaded|try again/i.test(msg);
        if (!isTransient) throw lastError;

        if (attempt === 1) {
          loadingEl.innerHTML = renderMarkdown(`_${model} busy, retrying..._`);
          await sleep(1400);
        }
      }
      if (model === "gemini-4-hydrogen") {
        loadingEl.innerHTML = renderMarkdown(`_Gemini 4 Hydrogen is overloaded, switching to Gemini 3.8 Flash..._`);
      }
    }
    throw lastError || new Error("Request failed.");
  }

  async function sendUserMessage(text) {
    if (!settings.apiKey) {
      switchTab("settings");
      alert("Please add your Gemini API key first.");
      return;
    }

    isBusy = true;
    els.sendBtn.disabled = true;

    if (chatHistory.length === 0) {
      els.chatFeed.innerHTML = "";
    }

    const userMsg = { role: "user", text };
    chatHistory.push(userMsg);
    appendMessageEl(userMsg, chatHistory.length - 1);
    saveJson(STORAGE_KEYS.CHAT, chatHistory);
    scrollToBottom();

    const loadingEl = appendMessageEl({ role: "assistant", text: "_Thinking..._" }, -1);
    scrollToBottom();

    try {
      const contents = chatHistory.map((m) => ({
        role: m.role === "user" ? "user" : "model",
        parts: [{ text: m.quiz ? `[Interactive Quiz: ${m.quiz.topic} (${m.quiz.questions.length} questions)]` : m.text }]
      }));

      const model = settings.model || DEFAULT_SETTINGS.model;
      const data = await callGeminiWithRetry(
        model,
        {
          systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
          contents,
          generationConfig: {
            temperature: 0.3
          }
        },
        loadingEl
      );

      const rawReply =
        data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ||
        "No response returned.";

      const quizObj = parseQuizJson(rawReply);
      loadingEl.remove();

      if (quizObj) {
        const assistantMsg = { role: "assistant", text: "", quiz: quizObj, progressSaved: null };
        chatHistory.push(assistantMsg);
        saveJson(STORAGE_KEYS.CHAT, chatHistory);
        appendMessageEl(assistantMsg, chatHistory.length - 1);
      } else {
        const { cleanText, savedSummary } = await handleProgressUpdate(rawReply);
        const assistantMsg = { role: "assistant", text: cleanText, progressSaved: savedSummary };
        chatHistory.push(assistantMsg);
        saveJson(STORAGE_KEYS.CHAT, chatHistory);
        appendMessageEl(assistantMsg, chatHistory.length - 1);
      }
      scrollToBottom();
    } catch (err) {
      loadingEl.innerHTML = renderMarkdown(
        `**Error:** ${err.message}\n\n_Tip: Open **Settings** and tap **Refresh Available Models from Key** to pick another model._`
      );
    } finally {
      isBusy = false;
      els.sendBtn.disabled = false;
    }
  }

  function parseQuizJson(reply) {
    const match = reply.match(/<quiz_json>\s*([\s\S]*?)\s*<\/quiz_json>/i);
    if (!match) return null;
    try {
      const cleaned = match[1].replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed.questions) && parsed.questions.length > 0) {
        parsed.answers = {};
        parsed.completed = false;
        return parsed;
      }
    } catch (e) {
      console.warn("Failed to parse quiz_json:", e);
    }
    return null;
  }

  async function handleProgressUpdate(reply) {
    const match = reply.match(/<progress_update>\s*([\s\S]*?)\s*<\/progress_update>/i);
    if (!match) {
      return { cleanText: reply.trim(), savedSummary: null };
    }

    const cleanText = reply.replace(match[0], "").trim();
    try {
      const jsonStr = match[1].replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const updated = JSON.parse(jsonStr);
      if (Array.isArray(updated.completed_days) && typeof updated.next_day === "number") {
        progress = updated;
        saveJson(STORAGE_KEYS.PROGRESS, progress);
        renderProgressUI();

        let syncNote = `Progress saved (Day ${progress.next_day} next)`;
        if (settings.ghToken && settings.ghRepo) {
          const synced = await pushToGithub(true);
          if (synced) syncNote += " • Synced to GitHub";
        }
        return { cleanText, savedSummary: syncNote };
      }
    } catch (e) {
      console.warn("Failed to parse progress_update:", e);
    }
    return { cleanText, savedSummary: null };
  }

  async function pullFromGithub(silent) {
    if (!settings.ghToken || !settings.ghRepo) {
      if (!silent) alert("Add your GitHub Repo and Token in Settings first.");
      return false;
    }
    try {
      const res = await fetch(
        `https://api.github.com/repos/${settings.ghRepo}/contents/progress_log.json`,
        {
          headers: {
            Authorization: `Bearer ${settings.ghToken}`,
            Accept: "application/vnd.github+json"
          }
        }
      );
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const data = await res.json();
      const decoded = decodeURIComponent(escape(atob(data.content.replace(/\n/g, ""))));
      const parsed = JSON.parse(decoded);
      if (Array.isArray(parsed.completed_days) && typeof parsed.next_day === "number") {
        progress = parsed;
        saveJson(STORAGE_KEYS.PROGRESS, progress);
        renderProgressUI();
        if (!silent) alert(`Pulled Day ${progress.next_day} from GitHub.`);
        return true;
      }
    } catch (err) {
      if (!silent) alert(`Pull failed: ${err.message}`);
    }
    return false;
  }

  async function pushToGithub(silent) {
    if (!settings.ghToken || !settings.ghRepo) {
      if (!silent) alert("Add your GitHub Repo and Token in Settings first.");
      return false;
    }
    try {
      const apiUrl = `https://api.github.com/repos/${settings.ghRepo}/contents/progress_log.json`;
      let sha;
      const getRes = await fetch(apiUrl, {
        headers: {
          Authorization: `Bearer ${settings.ghToken}`,
          Accept: "application/vnd.github+json"
        }
      });
      if (getRes.ok) {
        const existing = await getRes.json();
        sha = existing.sha;
      }

      const contentStr = JSON.stringify(progress, null, 2) + "\n";
      const b64 = btoa(unescape(encodeURIComponent(contentStr)));

      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${settings.ghToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: `Update Cabri G2 progress (Next: Day ${progress.next_day})`,
          content: b64,
          sha
        })
      });
      if (!putRes.ok) throw new Error(`GitHub ${putRes.status}`);
      if (!silent) alert("Progress pushed to GitHub.");
      return true;
    } catch (err) {
      if (!silent) alert(`Push failed: ${err.message}`);
      return false;
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInline(text) {
    return text
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }

  function renderMarkdown(md) {
    const escaped = escapeHtml(md);
    const lines = escaped.split(/\r?\n/);
    let html = "";
    let inList = null;
    let tableRows = [];

    const flushList = () => {
      if (inList) {
        html += `</${inList}>`;
        inList = null;
      }
    };

    const flushTable = () => {
      if (tableRows.length === 0) return;
      const rows = tableRows.filter((r) => !/^\|[\s|:-]+\|$/.test(r.trim()));
      if (rows.length > 0) {
        html += '<div class="table-wrap"><table>';
        rows.forEach((row, idx) => {
          const cells = row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
          const tag = idx === 0 ? "th" : "td";
          html += "<tr>" + cells.map((c) => `<${tag}>${formatInline(c.trim())}</${tag}>`).join("") + "</tr>";
        });
        html += "</table></div>";
      }
      tableRows = [];
    };

    for (const line of lines) {
      if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
        flushList();
        tableRows.push(line);
        continue;
      } else {
        flushTable();
      }

      if (/^###\s+/.test(line)) {
        flushList();
        html += `<h3>${formatInline(line.replace(/^###\s+/, ""))}</h3>`;
      } else if (/^##\s+/.test(line)) {
        flushList();
        html += `<h2>${formatInline(line.replace(/^##\s+/, ""))}</h2>`;
      } else if (/^#\s+/.test(line)) {
        flushList();
        html += `<h1>${formatInline(line.replace(/^#\s+/, ""))}</h1>`;
      } else if (/^\s*[-*]\s+/.test(line)) {
        if (inList !== "ul") {
          flushList();
          inList = "ul";
          html += "<ul>";
        }
        html += `<li>${formatInline(line.replace(/^\s*[-*]\s+/, ""))}</li>`;
      } else if (/^\s*\d+\.\s+/.test(line)) {
        if (inList !== "ol") {
          flushList();
          inList = "ol";
          html += "<ol>";
        }
        html += `<li>${formatInline(line.replace(/^\s*\d+\.\s+/, ""))}</li>`;
      } else if (line.trim() === "---") {
        flushList();
        html += "<hr />";
      } else if (line.trim() === "") {
        flushList();
      } else {
        flushList();
        html += `<p>${formatInline(line)}</p>`;
      }
    }

    flushList();
    flushTable();
    return html;
  }

  init();
})();

/*
  تيكو كورة (Tiko Koora) - الكود المحدث الكامل للإضافات
  يُحمل عبر <script src="tiko_koora_app.js"></script>
  ملاحظة: يجب تحميل tiko_koora_bank_clean.js قبل هذا الكود
*/

// إحاطة الكود بالكامل بـ DOMContentLoaded لضمان تحميل العناصر
document.addEventListener('DOMContentLoaded', () => {
  // --- إعدادات الاتصال بـ Supabase ---
  const SUPABASE_URL = "https://ywyymxwcujgxohqaujzv.supabase.co";
  const SUPABASE_ANON_KEY = "sb_publishable_6SM4nlJ-IdGQaxAN1r-p4Q_2oKI7VhR";

  // تهيئة عميل Supabase
  if (typeof supabase === 'undefined' && typeof window.supabase === 'undefined') {
    window.supabase = window.supabase || (typeof supabase !== 'undefined' ? supabase : null);
  }

  if (window.supabase && typeof window.supabase.createClient === 'function') {
    window.supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }

  /*
     تيكو كورة (Tiko Koora) - الوحدة الموحدة المحدثة
     تشمل: نظام الخبرة والليفلات، ربط TikoKooraBank.pick، إدارة المباراة والانسحاب،
     المطابقة والذكاء الاصطناعي، التحديات المشروطة، المتجر عبر Play Billing، وزر الرجوع للأندرويد.
  */

  // --- 1. نظام الخبرة والليفلات ---
  const XP_CONFIG = Object.freeze({
    BASE: 1000,
    STEP: 150,
    MAX_LEVEL: 50,
    WIN: 100,
    FORFEIT: -50,
    AI_EASY_MED: 0,
    AI_HARD_LEG: 50
  });

  function xpNeededForNextLevel(level) {
    if (!Number.isInteger(level) || level < 1) return XP_CONFIG.BASE;
    if (level >= XP_CONFIG.MAX_LEVEL) return 0;
    return XP_CONFIG.BASE + XP_CONFIG.STEP * (level - 1);
  }

  function totalXpForLevel(level) {
    if (!Number.isInteger(level) || level <= 1) return 0;
    const clamped = Math.min(level, XP_CONFIG.MAX_LEVEL);
    let total = 0;
    for (let lv = 1; lv < clamped; lv++) {
      total += xpNeededForNextLevel(lv);
    }
    return total;
  }

  function calculateLevel(totalXp) {
    const safeXp = Math.max(0, Number(totalXp) || 0);
    let level = 1;
    let remaining = safeXp;
    while (level < XP_CONFIG.MAX_LEVEL) {
      const needed = xpNeededForNextLevel(level);
      if (remaining >= needed) {
        remaining -= needed;
        level += 1;
      } else {
        break;
      }
    }
    return level;
  }

  function getMatchXpDelta({ outcome, isAI = false, aiDifficulty = "medium", networkDisconnected = false } = {}) {
    if (networkDisconnected) return 0;
    if (outcome === "forfeit") return XP_CONFIG.FORFEIT;
    if (outcome === "win") {
      if (isAI) {
        return aiDifficulty === "hard" || aiDifficulty === "legendary"
          ? XP_CONFIG.AI_HARD_LEG
          : XP_CONFIG.AI_EASY_MED;
      }
      return XP_CONFIG.WIN;
    }
    return 0;
  }

  function applyMatchOutcome(currentState, matchResult) {
    const prevXp = Math.max(0, Number(currentState?.xp) || 0);
    const prevLevel = Math.min(XP_CONFIG.MAX_LEVEL, Math.max(1, Number(currentState?.level) || 1));
    const delta = getMatchXpDelta(matchResult);
    const nextXp = Math.max(0, prevXp + delta);
    const nextLevel = Math.min(XP_CONFIG.MAX_LEVEL, Math.max(prevLevel, calculateLevel(nextXp)));
    return { xp: nextXp, level: nextLevel, delta };
  }

  const TikoKooraXP = Object.freeze({
    CONFIG: XP_CONFIG,
    xpNeededForNextLevel,
    totalXpForLevel,
    calculateLevel,
    getMatchXpDelta,
    applyMatchOutcome
  });
  window.TikoKooraXP = TikoKooraXP;

  // --- 2. الحالة والتخزين المؤقت ---
  const STORAGE_KEY = "tiko_koora_pro_state_v2";
  const defaultState = {
    coins: 250,
    xp: 0,
    level: 1,
    boosters: { shield: 1, multiplier: 0 },
    lastGiftAt: 0,
    claimedChallenges: [],
    progress: { hardCorrect: 0, onlineMatches: 0, consecutiveWins: 0 },
    stats: { realMatches: 0, aiMatches: 0, wins: 0 },
    inventory: { crowns: [], frames: [] },
    giftsHistory: ["مرحباً بك في نظام الهدايا والكوينز!"]
  };

  let proState;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    proState = {
      ...defaultState,
      ...parsed,
      boosters: { ...defaultState.boosters, ...(parsed.boosters || {}) },
      progress: { ...defaultState.progress, ...(parsed.progress || {}) },
      stats: { ...defaultState.stats, ...(parsed.stats || {}) },
      inventory: { ...defaultState.inventory, ...(parsed.inventory || {}) }
    };
  } catch {
    proState = structuredClone ? structuredClone(defaultState) : JSON.parse(JSON.stringify(defaultState));
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(proState));
    } catch {}
    renderHeader();
  }

  // --- 3. ربط بنك الأسئلة ---
  const secretAnswers = new Map();

  function ensureQuestionBank() {
    if (typeof window.TikoKooraBank !== "undefined" && typeof window.TikoKooraBank.pick === "function") {
      return window.TikoKooraBank;
    }
    if (!Array.isArray(window.QUESTIONS_DB) || window.QUESTIONS_DB.length === 0) {
      return null;
    }
    const questions = window.QUESTIONS_DB.filter(
      (q) => q && typeof q.question === "string" && Array.isArray(q.options) && q.options.length >= 2
    );
    let usedIds = new Set();

    function shuffleOrder(len) {
      const arr = Array.from({ length: len }, (_, i) => i);
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    window.TikoKooraBank = {
      pick(options) {
        const opts = options || {};
        const level = opts.level;
        const includeUnverified = !!opts.includeUnverified;
        let candidates = questions.filter((q) =>
          (!level || q.level === level) &&
          (includeUnverified || q.verify !== true) &&
          !usedIds.has(q.id)
        );
        if (candidates.length === 0) {
          // إعادة ضبط الأسئلة المستخدمة لهذا المستوى عند استنفادها
          questions.forEach((q) => {
            if (!level || q.level === level) usedIds.delete(q.id);
          });
          candidates = questions.filter((q) =>
            (!level || q.level === level) &&
            (includeUnverified || q.verify !== true)
          );
        }
        if (candidates.length === 0) {
          candidates = questions.filter((q) => includeUnverified || q.verify !== true);
        }
        if (candidates.length === 0) return null;

        const q = candidates[Math.floor(Math.random() * candidates.length)];
        usedIds.add(q.id);
        const order = shuffleOrder(q.options.length);
        const rawAnswer = Number.isInteger(q.answer_index) ? q.answer_index : (Number.isInteger(q.answer) ? q.answer : 0);
        return {
          id: q.id,
          level: q.level,
          question: q.question,
          options: order.map((idx) => q.options[idx]),
          correctIndex: order.indexOf(rawAnswer)
        };
      },
      resetSession() {
        usedIds = new Set();
      },
      total() {
        return questions.length;
      }
    };
    return window.TikoKooraBank;
  }

  function pickQuestion(level) {
    const bank = ensureQuestionBank();
    if (!bank || typeof bank.pick !== "function") {
      return null;
    }
    const picked = bank.pick({ level, includeUnverified: false });
    if (!picked) return null;
    secretAnswers.set(picked.id, picked.correctIndex);
    return {
      id: picked.id,
      level: picked.level,
      question: picked.question,
      options: picked.options.slice()
    };
  }

  function verifyAnswer(questionId, selectedIndex) {
    if (!secretAnswers.has(questionId)) return { valid: false, isCorrect: false };
    const expected = secretAnswers.get(questionId);
    secretAnswers.delete(questionId);
    const isCorrect = Number(selectedIndex) === expected;
    if (isCorrect && (matchState.difficulty === "hard" || matchState.difficulty === "legendary")) {
      proState.progress.hardCorrect += 1;
      saveState();
      renderChallenges();
    }
    return { valid: true, isCorrect, correctIndex: expected };
  }

  // --- 4. إدارة المباراة والاتصال والمطابقة ---
  const AI_ALIASES = ["أبو فهد", "صقر الرياض", "نجم جدة", "كابتن سامي", "فارس نجد", "تيكي تاكا"];
  const matchState = {
    active: false,
    mode: "challenge",
    isOnlineMatch: true,
    isAI: false,
    isHiddenAI: false,
    difficulty: "medium",
    rounds: 5,
    currentRound: 1,
    score: 0,
    answeredTurn: false,
    durationPerRound: 30,
    timeLeft: 30,
    opponentName: "—",
    isPausedByModal: false,
    isPausedByOffline: false,
    timerId: null,
    pingId: null,
    nextTurnTimerId: null,
    activeShield: false,
    activeMultiplier: false,
    onTimeExpired: null
  };

  function getEls() {
    return {
      proHub: document.getElementById("tk-pro-hub"),
      questionContainer: document.getElementById("tk-question-container"),
      roundBadge: document.getElementById("tk-round-badge"),
      remainingBadge: document.getElementById("tk-remaining-badge"),
      scoreBadge: document.getElementById("tk-score-badge"),
      turnFeedback: document.getElementById("tk-turn-feedback"),
      matchBar: document.getElementById("tk-match-bar"),
      timer: document.getElementById("tk-match-timer"),
      opponent: document.getElementById("tk-opponent-badge"),
      netBadge: document.getElementById("tk-net-badge"),
      exitBtn: document.getElementById("tk-exit-match-btn"),
      exitModal: document.getElementById("tk-exit-modal"),
      confirmExitBtn: document.getElementById("tk-confirm-exit-btn"),
      cancelExitBtn: document.getElementById("tk-cancel-exit-btn"),
      offlineBanner: document.getElementById("tk-offline-banner"),
      retryOnlineBtn: document.getElementById("tk-retry-online-btn"),
      offlineQuitBtn: document.getElementById("tk-offline-quit-btn"),
      mmModal: document.getElementById("tk-matchmaking-modal"),
      mmStatus: document.getElementById("tk-matchmaking-status"),
      mmCancelBtn: document.getElementById("tk-cancel-matchmaking-btn")
    };
  }

  function isMatchPaused() { return matchState.isPausedByModal || matchState.isPausedByOffline; }
  function renderTimer() { const els = getEls(); if (els.timer) els.timer.textContent = matchState.timeLeft; }

  function updateNetStatus(online) {
    const els = getEls();
    if (els.netBadge) {
      els.netBadge.textContent = online ? "متصل" : "غير متصل";
      els.netBadge.style.background = online ? "rgba(34,197,94,0.2)" : "rgba(239,68,68,0.2)";
      els.netBadge.style.color = online ? "#bbf7d0" : "#fecaca";
      els.netBadge.style.borderColor = online ? "#22c55e" : "#ef4444";
    }
    if (!online && matchState.active && matchState.isOnlineMatch) {
      matchState.isPausedByOffline = true;
      if (els.offlineBanner) els.offlineBanner.style.display = "flex";
    } else if (online) {
      matchState.isPausedByOffline = false;
      if (els.offlineBanner) els.offlineBanner.style.display = "none";
    }
  }

  async function checkRealConnection() {
    if (!navigator.onLine) { updateNetStatus(false); return false; }
    const healthUrl = window.TIKO_KOORA_HEALTH_URL;
    if (!healthUrl) { updateNetStatus(true); return true; }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);
    try {
      await fetch(healthUrl, { method: "HEAD", mode: "no-cors", cache: "no-store", signal: controller.signal });
      updateNetStatus(true); return true;
    } catch { updateNetStatus(false); return false; } finally { clearTimeout(timeoutId); }
  }

  async function recordMatchResult({ outcome = "loss", networkDisconnected = false, matchId = null } = {}) {
    const res = applyMatchOutcome(proState, {
      outcome,
      isAI: matchState.isAI,
      aiDifficulty: matchState.difficulty,
      networkDisconnected
    });

    if (window.supabase && matchId && !matchState.isAI && !networkDisconnected) {
      try {
        const { error } = await window.supabase.rpc('record_match_result', {
          p_match_id: matchId,
          p_xp_delta: res.delta,
          p_coins_delta: (outcome === "win" ? (matchState.activeMultiplier ? 100 : 50) : 0)
        });
        if (error) throw error;
      } catch (err) {
        console.error("تعذر تحديث النتيجة على الخادم:", err);
        showToast("خطأ في مزامنة النتيجة مع الخادم.");
        return res;
      }
    }

    proState.xp = res.xp;
    proState.level = res.level;

    if (matchState.isAI) proState.stats.aiMatches += 1;
    else { proState.stats.realMatches += 1; proState.progress.onlineMatches += 1; }

    if (outcome === "win") {
      proState.stats.wins += 1;
      proState.progress.consecutiveWins += 1;
      const baseCoins = matchState.mode === "no_mistakes" ? 100 : 50;
      const earnedCoins = matchState.activeMultiplier ? baseCoins * 2 : baseCoins;
      proState.coins += earnedCoins;
      showToast(`فوز! +${res.delta} XP و +${earnedCoins} كوينز`);
    } else if (outcome === "forfeit" && !networkDisconnected) {
      proState.progress.consecutiveWins = 0;
      showToast(`تم الانسحاب (${res.delta} XP)`);
    } else if (!networkDisconnected) {
      proState.progress.consecutiveWins = 0;
    }

    saveState();
    renderChallenges();
    return res;
  }

  function stopMatchTimers() {
    clearInterval(matchState.timerId);
    clearInterval(matchState.pingId);
    matchState.timerId = null;
    matchState.pingId = null;
  }

  function quitMatch({ isForfeit = false, networkDisconnected = false } = {}) {
    const els = getEls();
    if (matchState.active && isForfeit) {
      recordMatchResult({ outcome: "forfeit", networkDisconnected, matchId: matchState.matchId });
    }
    matchState.active = false;
    matchState.isPausedByModal = false;
    matchState.isPausedByOffline = false;
    matchState.activeShield = false;
    matchState.activeMultiplier = false;
    stopMatchTimers();

    if (els.exitModal) els.exitModal.style.display = "none";
    if (els.offlineBanner) els.offlineBanner.style.display = "none";
    if (els.matchBar) els.matchBar.style.display = "none";
    matchState.timeLeft = matchState.durationPerRound;
    renderTimer();
    if (typeof goHome === "function") goHome();
  }

  function startMatch({
    mode = "challenge",
    duration = 30,
    rounds = 5,
    difficulty = "medium",
    online = true,
    isAI = false,
    isHiddenAI = false,
    opponent = "منافس",
    onTimeExpired = null,
    matchId = null
  } = {}) {
    const els = getEls();
    matchState.active = true;
    matchState.matchId = matchId;
    matchState.mode = mode;
    matchState.isOnlineMatch = online;
    matchState.isAI = isAI;
    matchState.isHiddenAI = isHiddenAI;
    matchState.difficulty = difficulty;
    matchState.rounds = rounds;
    matchState.currentRound = 1;
    matchState.questionsPerRound = 3; // Fixed number of questions per round
    matchState.remainingQuestions = matchState.questionsPerRound;
    matchState.score = 0;
    matchState.durationPerRound = duration;
    matchState.timeLeft = duration;
    matchState.opponentName = opponent;
    matchState.isPausedByModal = false;
    matchState.isPausedByOffline = false;
    matchState.onTimeExpired = typeof onTimeExpired === "function" ? onTimeExpired : null;

    if (els.matchBar) els.matchBar.style.display = "flex";
    if (els.opponent) {
      const label = isAI && !isHiddenAI ? `${opponent} (ذكاء اصطناعي)` : opponent;
      els.opponent.textContent = `المنافس: ${label}`;
    }

    // Reset UI
    if (els.roundBadge) els.roundBadge.textContent = `الجولة ${matchState.currentRound}`;
    if (els.scoreBadge) els.scoreBadge.style.display = 'none'; // Hide points
    if (els.remainingBadge) els.remainingBadge.textContent = `متبقي: ${matchState.remainingQuestions} أسئلة`;

    renderTimer();

    // عرض السؤال الأول
    const q = pickQuestion(difficulty);
    if (q) renderQuestion(q);
    else showToast("لا توجد أسئلة متاحة.");

    if (typeof history !== "undefined" && typeof history.pushState === "function") {
      try { history.pushState({ tkInMatch: true }, ""); } catch {}
    }

    stopMatchTimers();
    matchState.timerId = setInterval(() => {
      if (!matchState.active || isMatchPaused()) return;
      if (matchState.timeLeft > 0) {
        matchState.timeLeft -= 1;
        renderTimer();
      }
      if (matchState.timeLeft <= 0) {
        stopMatchTimers();
        showToast("انتهى وقت الجولة!");
        if (matchState.onTimeExpired) {
          matchState.onTimeExpired();
        } else {
          quitMatch({ isForfeit: false });
        }
      }
    }, 1000);

    matchState.pingId = setInterval(checkRealConnection, 5000);
    showToast(`بدأت المباراة ضد ${opponent}!`);
  }

  // --- 5. عرض الواجهة ---
  function showToast(msg) {
    const toast = document.getElementById("tk-hub-toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = "block";
    clearTimeout(window.__tkToastTimer);
    window.__tkToastTimer = setTimeout(() => { toast.style.display = "none"; }, 3000);
  }

  function renderHeader() {
    const cEl = document.getElementById("tk-coins-val");
    const xEl = document.getElementById("tk-xp-val");
    const lEl = document.getElementById("tk-level-val");
    const bEl = document.getElementById("tk-boosters-val");
    if (cEl) cEl.textContent = proState.coins;
    if (xEl) xEl.textContent = proState.xp;
    if (lEl) lEl.textContent = proState.level;
    if (bEl) bEl.textContent = (proState.boosters.shield || 0) + (proState.boosters.multiplier || 0);
  }

  function renderQuestion(qData) {
    const container = document.getElementById("tk-question-container");
    const textEl = document.getElementById("tk-question-text");
    const optionsEl = document.getElementById("tk-options-container");
    const remainingEl = document.getElementById("tk-remaining-badge");

    if (!container || !textEl || !optionsEl) return;

    // Challenge variation labels
    let clueLabel = "سؤال:";
    if (qData.question.includes("من أنا") || qData.question.includes("من هو")) {
        clueLabel = "🧩 لغز لاعب:";
    } else if (qData.question.includes("كم") || qData.question.includes("متى") || qData.question.includes("عام")) {
        clueLabel = "🔢 إحصائيات وتاريخ:";
    } else if (qData.question.includes("أين") || qData.question.includes("ملعب") || qData.question.includes("مدينة")) {
        clueLabel = "🏟️ ملاعب ومدن:";
    } else {
        clueLabel = "⚽ سؤال كروي:";
    }

    textEl.innerHTML = `<div style="font-size:14px; color:#d1fae5; margin-bottom:4px; opacity:0.8;">${clueLabel}</div>${qData.question}`;

    optionsEl.innerHTML = qData.options.map((opt, index) => `
      <button type="button" class="tk-option-btn" data-index="${index}" data-q-id="${qData.id}" style="padding:12px; border-radius:10px; border:1px solid rgba(255,255,255,0.2); background:rgba(255,255,255,0.08); color:#fff; cursor:pointer; font-weight:700; transition: all 0.2s;">
        ${opt}
      </button>
    `).join("");

    if (remainingEl) {
        remainingEl.textContent = `متبقي: ${matchState.remainingQuestions} أسئلة`;
    }

    container.style.display = "block";
    container.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const challenges = [
    { id: "c1", title: "قاهر الأسئلة الصعبة", desc: "أجب على 10 أسئلة من المستوى الصعب أو الأسطوري", target: 10, type: "hardCorrect", reward: 150 },
    { id: "c2", title: "نجم الأونلاين", desc: "أكمل 3 مواجهات مباشرة عبر الإنترنت", target: 3, type: "onlineMatches", reward: 200 },
    { id: "c3", title: "سلسلة الانتصارات", desc: "حقق فوزين متتاليين دون خروج مبكر", target: 2, type: "consecutiveWins", reward: 250 }
  ];

  function renderChallenges() {
    const list = document.getElementById("tk-challenges-list");
    if (!list) return;
    list.innerHTML = challenges.map((ch) => {
      const current = proState.progress[ch.type] || 0;
      const progressPercent = Math.min(100, Math.round((current / ch.target) * 100));
      const isDone = current >= ch.target;
      const isClaimed = proState.claimedChallenges.includes(ch.id);

      return `
        <div style="padding:12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid ${isDone ? "rgba(34,197,94,0.35)" : "rgba(255,255,255,0.1)"};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px;">
            <div>
              <div style="font-weight:800;font-size:14px;">${ch.title}</div>
              <div style="font-size:11px;color:#b7d4c4;">${ch.desc} • <span style="color:#ffc107;">+${ch.reward} 🪙</span></div>
            </div>
            <button type="button" data-id="${ch.id}" class="tk-claim-btn" ${(!isDone || isClaimed) ? "disabled" : ""}
              style="padding:6px 12px;border-radius:8px;border:none;background:${isClaimed ? "#374151" : (isDone ? "#22c55e" : "#1f2937")};color:${isDone && !isClaimed ? "#052e16" : "#fff"};font-weight:800;font-size:12px;cursor:${isDone && !isClaimed ? "pointer" : "default"};">
              ${isClaimed ? "تم الاستلام" : (isDone ? "استلام" : `${Math.min(current, ch.target)}/${ch.target}`)}
            </button>
          </div>
          <div style="height:4px;background:rgba(255,255,255,0.1);border-radius:2px;overflow:hidden;">
            <div style="height:100%;width:${progressPercent}%;background:${isDone ? "#22c55e" : "#ffc107"};transition:width 0.3s;"></div>
          </div>
        </div>
      `;
    }).join("");

    list.querySelectorAll(".tk-claim-btn:not([disabled])").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-id");
        const ch = challenges.find((c) => c.id === id);
        if (!ch || proState.claimedChallenges.includes(id)) return;
        const current = proState.progress[ch.type] || 0;
        if (current < ch.target) {
          showToast("لم تكمل شرط التحدي بعد.");
          return;
        }
        proState.claimedChallenges.push(id);
        proState.coins += ch.reward;
        showToast(`تم استلام مكافأة التحدي: +${ch.reward} كوينز!`);
        saveState();
        renderChallenges();
      });
    });
  }

  function renderGiftsLog() {
    const log = document.getElementById("tk-gifts-log");
    if (!log) return;
    log.innerHTML = proState.giftsHistory.slice(0, 5).map((entry) => `<div>• ${entry}</div>`).join("");
  }

  function claimGift() {
    const now = Date.now();
    const cooldownMs = 60 * 1000;
    if (now - proState.lastGiftAt < cooldownMs) {
      const remSec = Math.ceil((cooldownMs - (now - proState.lastGiftAt)) / 1000);
      showToast(`الهدية التالية متاحة خلال ${remSec} ثانية.`);
      return;
    }
    proState.lastGiftAt = now;
    proState.coins += 150;
    proState.boosters.shield = (proState.boosters.shield || 0) + 1;
    const text = "هدية مستلمة: +150 كوينز و +1 درع حماية";
    proState.giftsHistory.unshift(text);
    saveState();
    renderGiftsLog();
    showToast(text);
  }

  // --- 6. المستمعون للأحداث (باستخدام تفويض الأحداث) ---
  document.addEventListener('click', (e) => {
    const target = e.target;

    // تبديل التبويبات
    if (target.matches('.tk-tab-btn')) {
      const tab = target.getAttribute("data-tab");
      document.querySelectorAll(".tk-panel").forEach((p) => {
        p.style.display = p.id === `tk-panel-${tab}` ? "block" : "none";
      });
      document.querySelectorAll(".tk-tab-btn").forEach((b) => {
        const active = b.getAttribute("data-tab") === tab;
        b.style.background = active ? "#ffc107" : "rgba(255,255,255,0.06)";
        b.style.color = active ? "#092215" : "#fff";
        b.style.borderColor = active ? "#ffc107" : "rgba(255,255,255,0.2)";
      });
      if (tab === "challenges") renderChallenges();
      if (tab === "gifts") renderGiftsLog();
      return;
    }

    // مطابقة التحدي
    if (target.id === "tk-start-challenge-btn") {
      const rounds = parseInt(document.getElementById("tk-challenge-rounds")?.value, 10) || 5;
      const duration = parseInt(document.getElementById("tk-challenge-time")?.value, 10) || 30;
      const difficulty = document.getElementById("tk-challenge-level")?.value || "medium";
      const timeoutSec = 10;
      const els = getEls();
      if (els.mmModal) els.mmModal.style.display = "flex";
      if (els.mmStatus) els.mmStatus.textContent = "يتم الآن مطابقتك مع لاعب متاح...";
      let cancelled = false;
      let elapsed = 0;
      clearInterval(activeMmTimer);
      const stopSearch = () => { cancelled = true; clearInterval(activeMmTimer); if (els.mmModal) els.mmModal.style.display = "none"; };
      if (els.mmCancelBtn) els.mmCancelBtn.onclick = stopSearch;
      activeMmTimer = setInterval(() => {
        if (cancelled) return;
        elapsed += 1;
        if (elapsed >= timeoutSec) {
          stopSearch();
          const alias = AI_ALIASES[Math.floor(Math.random() * AI_ALIASES.length)];
          startMatch({ mode: "challenge", duration, rounds, difficulty, online: false, isAI: true, isHiddenAI: true, opponent: alias });
        } else if (els.mmStatus) els.mmStatus.textContent = `جارٍ البحث... (${elapsed}/${timeoutSec}ث)`;
      }, 1000);
      return;
    }

    // لعب ضد AI
    if (target.id === "tk-start-ai-btn") {
      const rounds = parseInt(document.getElementById("tk-challenge-rounds")?.value, 10) || 5;
      const duration = parseInt(document.getElementById("tk-challenge-time")?.value, 10) || 30;
      const difficulty = document.getElementById("tk-challenge-level")?.value || "medium";
      const alias = AI_ALIASES[Math.floor(Math.random() * AI_ALIASES.length)];
      startMatch({ mode: "ai", duration, rounds, difficulty, online: false, isAI: true, isHiddenAI: false, opponent: alias });
      return;
    }

    // إطلاق الأنماط
    if (target.matches('.tk-mode-launch') || target.closest('.tk-mode-launch')) {
      const btn = target.matches('.tk-mode-launch') ? target : target.closest('.tk-mode-launch');
      const mode = btn.getAttribute("data-mode") || "timed_60";
      const duration = parseInt(btn.getAttribute("data-duration"), 10) || 60;
      const level = btn.getAttribute("data-level") || "medium";
      const online = btn.getAttribute("data-online") === "true";
      const title = btn.getAttribute("data-mode-title") || "نمط لعب";
      startMatch({ mode, duration, difficulty: level, online, isAI: !online, opponent: title });
      return;
    }

    // شراء حزم IAP
    if (target.matches('.tk-iap-pack') || target.closest('.tk-iap-pack')) {
      const btn = target.matches('.tk-iap-pack') ? target : target.closest('.tk-iap-pack');
      const sku = btn.getAttribute("data-sku");
      const label = btn.getAttribute("data-label") || "باقة";
      showToast(`"${label}" متاحة حصرياً عبر متجر جوجل بعد النشر.`);
      return;
    }

    // شراء أدوات
    if (target.matches('.tk-buy-item') || target.closest('.tk-buy-item')) {
      const btn = target.matches('.tk-buy-item') ? target : target.closest('.tk-buy-item');
      const item = btn.getAttribute("data-item");
      const cost = parseInt(btn.getAttribute("data-cost"), 10) || 0;
      const name = btn.getAttribute("data-name") || "أداة";
      if (proState.coins < cost) { showToast("رصيد الكوينز غير كافٍ."); return; }
      proState.coins -= cost;
      proState.boosters[item] = (proState.boosters[item] || 0) + 1;
      saveState();
      showToast(`تم شراء (${name}) بنجاح!`);
      return;
    }

    // استلام هدايا
    if (target.id === "tk-claim-gift-btn") {
      claimGift();
      return;
    }
    if (target.id === "tk-quick-gift-btn") {
      document.querySelector('.tk-tab-btn[data-tab="gifts"]')?.click();
      claimGift();
      return;
    }

    // إدارة المباراة
    const els = getEls();
    if (target.id === "tk-exit-match-btn") { matchState.isPausedByModal = true; if (els.exitModal) els.exitModal.style.display = "flex"; return; }
    if (target.id === "tk-cancel-exit-btn") { matchState.isPausedByModal = false; if (els.exitModal) els.exitModal.style.display = "none"; return; }
    if (target.id === "tk-confirm-exit-btn") { quitMatch({ isForfeit: true }); return; }
    if (target.id === "tk-offline-quit-btn") { quitMatch({ isForfeit: false, networkDisconnected: true }); return; }
    if (target.id === "tk-retry-online-btn") { checkRealConnection(); return; }

    // التعامل مع الإجابات
    if (target.matches('.tk-option-btn') || target.closest('.tk-option-btn')) {
      const btn = target.matches('.tk-option-btn') ? target : target.closest('.tk-option-btn');
      const qId = btn.getAttribute("data-q-id");
      const index = parseInt(btn.getAttribute("data-index"), 10);

      const result = verifyAnswer(qId, index);
      if (result.isCorrect) {
          showToast("إجابة صحيحة!");
      } else {
          showToast("إجابة خاطئة.");
      }

      // Load next question
      matchState.remainingQuestions -= 1;

      if (matchState.remainingQuestions > 0) {
        const nextQ = pickQuestion(matchState.difficulty);
        if (nextQ) renderQuestion(nextQ);
        else {
            document.getElementById("tk-question-container").style.display = "none";
            showToast("انتهت الأسئلة!");
        }
      } else {
          // Round complete
          matchState.currentRound += 1;
          if (matchState.currentRound <= matchState.rounds) {
              matchState.remainingQuestions = matchState.questionsPerRound;
              showToast(`الجولة ${matchState.currentRound} تبدأ!`);
              const els = getEls();
              if (els.roundBadge) els.roundBadge.textContent = `الجولة ${matchState.currentRound}`;
              const nextQ = pickQuestion(matchState.difficulty);
              if (nextQ) renderQuestion(nextQ);
          } else {
              document.getElementById("tk-question-container").style.display = "none";
              showToast("انتهت المباراة!");
              quitMatch({ isForfeit: false });
          }
      }
      return;
    }
  });
  let activeMmTimer = null;

  renderHeader();
  renderChallenges();
  renderGiftsLog();
});

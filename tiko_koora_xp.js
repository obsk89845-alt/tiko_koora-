/*
  تيكو كورة (Tiko Koora) - وحدة نظام الخبرة والليفلات (دوال نقية قابلة للاختبار)
  - الليفل الثاني يتطلب 1000 خبرة.
  - صيغة الليفل التالي: 1000 + 150 * (الليفل - 1).
  - السقف: الليفل 50.
  - فوز ضد لاعب حقيقي: +100 خبرة.
  - الذكاء الاصطناعي: سهل ومتوسط = 0 خبرة، صعب وأسطوري = +50 خبرة.
  - الانسحاب الإرادي: -50 خبرة (الحد الأدنى صفر، بدون خصم عند انقطاع الشبكة، وبدون نزول لليفل).
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TikoKooraXP = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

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

  function getMatchXpDelta(opts) {
    const {
      outcome = "loss",
      isAI = false,
      aiDifficulty = "medium",
      networkDisconnected = false
    } = opts || {};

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
    const prevXp = Math.max(0, Number(currentState && currentState.xp) || 0);
    const prevLevel = Math.min(
      XP_CONFIG.MAX_LEVEL,
      Math.max(1, Number(currentState && currentState.level) || 1)
    );
    const delta = getMatchXpDelta(matchResult);
    const nextXp = Math.max(0, prevXp + delta);
    const nextLevel = Math.min(
      XP_CONFIG.MAX_LEVEL,
      Math.max(prevLevel, calculateLevel(nextXp))
    );
    return { xp: nextXp, level: nextLevel, delta };
  }

  return Object.freeze({
    CONFIG: XP_CONFIG,
    xpNeededForNextLevel,
    totalXpForLevel,
    calculateLevel,
    getMatchXpDelta,
    applyMatchOutcome
  });
});

if (typeof require === "function" && require.main === module) {
  const assert = require("assert");
  const XP = module.exports;

  // Threshold tests
  assert.strictEqual(XP.totalXpForLevel(1), 0, "Level 1 starts at 0 XP");
  assert.strictEqual(XP.totalXpForLevel(2), 1000, "Level 2 requires exactly 1000 XP");
  assert.strictEqual(XP.xpNeededForNextLevel(1), 1000, "Level 1 -> 2 requires 1000 XP");
  assert.strictEqual(XP.xpNeededForNextLevel(2), 1150, "Level 2 -> 3 requires 1150 XP");
  assert.strictEqual(XP.totalXpForLevel(3), 2150, "Level 3 requires 2150 cumulative XP");
  assert.strictEqual(XP.xpNeededForNextLevel(50), 0, "Level 50 is the cap");

  // Level calculation tests
  assert.strictEqual(XP.calculateLevel(0), 1);
  assert.strictEqual(XP.calculateLevel(999), 1);
  assert.strictEqual(XP.calculateLevel(1000), 2);
  assert.strictEqual(XP.calculateLevel(2149), 2);
  assert.strictEqual(XP.calculateLevel(2150), 3);
  assert.strictEqual(XP.calculateLevel(9999999), 50, "Level caps at 50");

  // Match outcome tests
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 0, level: 1 }, { outcome: "win", isAI: false }),
    { xp: 100, level: 1, delta: 100 }
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 20, level: 1 }, { outcome: "forfeit", isAI: false }),
    { xp: 0, level: 1, delta: -50 },
    "Forfeit clamps XP at 0"
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 1010, level: 2 }, { outcome: "forfeit", isAI: false }),
    { xp: 960, level: 2, delta: -50 },
    "Forfeit subtracts 50 XP without level-down"
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 500, level: 1 }, { outcome: "forfeit", networkDisconnected: true }),
    { xp: 500, level: 1, delta: 0 },
    "Network disconnect applies 0 penalty"
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 500, level: 1 }, { outcome: "win", isAI: true, aiDifficulty: "easy" }),
    { xp: 500, level: 1, delta: 0 },
    "AI easy gives 0 XP"
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 500, level: 1 }, { outcome: "win", isAI: true, aiDifficulty: "medium" }),
    { xp: 500, level: 1, delta: 0 },
    "AI medium gives 0 XP"
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 500, level: 1 }, { outcome: "win", isAI: true, aiDifficulty: "hard" }),
    { xp: 550, level: 1, delta: 50 },
    "AI hard gives +50 XP"
  );
  assert.deepStrictEqual(
    XP.applyMatchOutcome({ xp: 500, level: 1 }, { outcome: "win", isAI: true, aiDifficulty: "legendary" }),
    { xp: 550, level: 1, delta: 50 },
    "AI legendary gives +50 XP"
  );

  console.log("All TikoKooraXP tests passed (Level 2 = 1000 XP).");
}

// =========================================================
// 붕어빵 아줌마 - 12구 원형 철판 타이쿤 (Prototype Draft)
// =========================================================

const CONFIG = {
  SHIFT_SECONDS: 120,
  SLOTS: 12,
  COOK_SIDE1_SEC: 6.5,     // 앞면 익는 시간
  COOK_SIDE2_SEC: 6.5,     // 뒷면 익는 시간
  GRACE_BURN_SEC: 9.0,     // 다 익고 방치 시 타는 시간
  COOL_SEC: 20.0,          // 완성 받침에서 식는 시간 (20초)
  BATTER_MAX: 7,           // 반죽 최대 횟수 (엇박자)
  REDBEAN_MAX: 5,          // 팥 최대 횟수 (엇박자)
  REFILL_LOCK_SEC: 10.0,   // 리필 중 반죽/팥 사용 불가 시간 (10초)
  PRICE_HOT: 1000,
  PRICE_COLD: 500,
  RACK_MAX: 12,
  WHEEL_RADIUS: 132,
  // 하단 3개 슬롯 (5, 6, 7시 방향)이 작업 구역
  WORK_POSITIONS: [5, 6, 7],
};

// -------------------- Sound FX (Web Audio API) --------------------
let audioCtx = null;
function playTone(freq, duration = 0.08, type = "triangle", gainVal = 0.08, slideTo = null) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + duration);
    }
    gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // Audio blocked or unsupported
  }
}

const sfx = {
  rotate: () => playTone(320, 0.06, "square", 0.04, 240),
  open: () => playTone(520, 0.08, "triangle", 0.07, 680),
  close: () => playTone(360, 0.07, "triangle", 0.07, 220),
  fill: () => playTone(260, 0.16, "sine", 0.09, 440),
  flip: () => playTone(440, 0.1, "triangle", 0.08, 660),
  ding: () => {
    playTone(880, 0.12, "sine", 0.07);
    setTimeout(() => playTone(1174, 0.18, "sine", 0.06), 70);
  },
  hotSale: () => {
    playTone(659, 0.1, "triangle", 0.09);
    setTimeout(() => playTone(988, 0.18, "triangle", 0.09), 80);
  },
  coldSale: () => playTone(330, 0.28, "sawtooth", 0.05, 190),
  burn: () => playTone(150, 0.22, "sawtooth", 0.06, 95),
  refillStart: () => playTone(400, 0.12, "square", 0.05, 300),
  refillDone: () => {
    playTone(587, 0.1, "sine", 0.08);
    setTimeout(() => playTone(880, 0.16, "sine", 0.08), 90);
  },
  error: () => playTone(180, 0.11, "square", 0.05),
};

// -------------------- Game State --------------------
const state = {
  running: false,
  timeLeft: CONFIG.SHIFT_SECONDS,
  rotationStep: 0, // integer step; angle = rotationStep * 30 deg
  revenue: 0,
  happyCount: 0,
  sadCount: 0,
  burntCount: 0,
  batter: CONFIG.BATTER_MAX,
  redbean: CONFIG.REDBEAN_MAX,
  refillTarget: null, // 'batter' | 'redbean' | null
  refillLeft: 0,
  molds: [],
  rack: [],
  lastTick: 0,
  rafId: null,
  customerReactTimer: 0,
};

function createEmptyMolds() {
  return Array.from({ length: CONFIG.SLOTS }, (_, i) => ({
    index: i,
    status: "closed_empty", // closed_empty | open_empty | open_filled | cooking_side1 | ready_flip | cooking_side2 | ready_open | open_done | burnt
    progress: 0,
    grace: 0,
    dinged: false,
  }));
}

// -------------------- DOM References --------------------
const el = {
  titleScreen: document.getElementById("title-screen"),
  gameScreen: document.getElementById("game-screen"),
  howtoModal: document.getElementById("howto-modal"),
  resultModal: document.getElementById("result-modal"),
  btnStart: document.getElementById("btn-start"),
  btnHowto: document.getElementById("btn-howto"),
  btnCloseHowto: document.getElementById("btn-close-howto"),
  btnHowtoStart: document.getElementById("btn-howto-start"),
  btnRetry: document.getElementById("btn-retry"),
  btnToTitle: document.getElementById("btn-to-title"),

  timerFill: document.getElementById("timer-fill"),
  timerText: document.getElementById("timer-text"),
  revenueText: document.getElementById("revenue-text"),
  happyCount: document.getElementById("happy-count"),
  sadCount: document.getElementById("sad-count"),
  statusToast: document.getElementById("status-toast"),

  customerCard: document.getElementById("customer-card"),
  customerAvatar: document.getElementById("customer-avatar"),
  customerMsg: document.getElementById("customer-msg"),
  customerDemand: document.getElementById("customer-demand"),

  grillWheel: document.getElementById("grill-wheel"),
  moldLayer: document.getElementById("mold-layer"),
  btnRotCcw: document.getElementById("btn-rot-ccw"),
  btnRotCw: document.getElementById("btn-rot-cw"),
  rotLabel: document.getElementById("rot-label"),

  rackGrid: document.getElementById("rack-grid"),
  rackCount: document.getElementById("rack-count"),
  btnSellBest: document.getElementById("btn-sell-best"),

  btnBatterTub: document.getElementById("btn-batter-tub"),
  btnRedbeanTub: document.getElementById("btn-redbean-tub"),
  batterBar: document.getElementById("batter-bar"),
  redbeanBar: document.getElementById("redbean-bar"),
  batterCount: document.getElementById("batter-count"),
  redbeanCount: document.getElementById("redbean-count"),
  batterOverlay: document.getElementById("batter-overlay"),
  redbeanOverlay: document.getElementById("redbean-overlay"),
  refillLockBadge: document.getElementById("refill-lock-badge"),
  btnFill: document.getElementById("btn-fill"),

  resRevenue: document.getElementById("res-revenue"),
  resHappy: document.getElementById("res-happy"),
  resSad: document.getElementById("res-sad"),
  resBurnt: document.getElementById("res-burnt"),
};

// -------------------- Helpers --------------------
function setToast(msg) {
  el.statusToast.textContent = msg;
}

function getVisualPosition(moldIndex) {
  // Mold index 0 starts at 12 o'clock (0). Rotating clockwise by +1 moves index 0 to position 1.
  return ((moldIndex + state.rotationStep) % CONFIG.SLOTS + CONFIG.SLOTS) % CONFIG.SLOTS;
}

function isInWorkZone(moldIndex) {
  return CONFIG.WORK_POSITIONS.includes(getVisualPosition(moldIndex));
}

function buildMoldElements() {
  el.moldLayer.innerHTML = "";
  const cx = 188;
  const cy = 188;
  for (let i = 0; i < CONFIG.SLOTS; i++) {
    const angleRad = ((i * 30) - 90) * (Math.PI / 180);
    const x = cx + Math.cos(angleRad) * CONFIG.WHEEL_RADIUS;
    const y = cy + Math.sin(angleRad) * CONFIG.WHEEL_RADIUS;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mold-slot";
    btn.dataset.index = String(i);
    btn.style.left = `${x}px`;
    btn.style.top = `${y}px`;
    btn.addEventListener("click", () => handleMoldClick(i));
    el.moldLayer.appendChild(btn);
  }
}

function rotateWheel(delta) {
  if (!state.running) return;
  state.rotationStep += delta;
  sfx.rotate();
  renderGrill();
}

// -------------------- Gameplay Actions --------------------
function handleMoldClick(index) {
  if (!state.running) return;
  const mold = state.molds[index];
  if (!isInWorkZone(index)) {
    sfx.error();
    setToast("아래 주황색 작업 구역으로 철판을 돌린 뒤 클릭하세요!");
    return;
  }

  switch (mold.status) {
    case "closed_empty":
      mold.status = "open_empty";
      sfx.open();
      setToast("뚜껑을 열었어요! 오른쪽 [속채움] 버튼으로 반죽+팥을 넣으세요.");
      break;

    case "open_empty":
      mold.status = "closed_empty";
      sfx.close();
      setToast("빈 구를 닫았습니다.");
      break;

    case "open_filled":
      mold.status = "cooking_side1";
      mold.progress = 0;
      mold.grace = 0;
      mold.dinged = false;
      sfx.close();
      setToast("앞면을 굽기 시작! 게이지가 차면 돌려서 뒤집어주세요.");
      break;

    case "cooking_side1":
    case "cooking_side2":
      sfx.error();
      setToast("아직 굽는 중이에요! 게이지가 꽉 찰 때까지 기다려주세요.");
      break;

    case "ready_flip":
      mold.status = "cooking_side2";
      mold.progress = 0;
      mold.grace = 0;
      mold.dinged = false;
      sfx.flip();
      setToast("착! 앞뒤를 뒤집었어요. 뒷면도 맛있게 익는 중!");
      break;

    case "ready_open":
      mold.status = "open_done";
      sfx.open();
      setToast("노릇노릇 완성! 한 번 더 누르면 완성 받침으로 올려요!");
      break;

    case "open_done":
      if (state.rack.length >= CONFIG.RACK_MAX) {
        sfx.error();
        setToast("완성 받침이 가득 찼어요! 먼저 붕어빵을 팔아주세요.");
        return;
      }
      state.rack.push({ id: Date.now() + Math.random(), age: 0 });
      mold.status = "closed_empty";
      mold.progress = 0;
      mold.grace = 0;
      sfx.flip();
      setToast("완성 받침에 올렸어요! 20초 안에 팔아야 따뜻해요.");
      renderRack();
      break;

    case "burnt":
      mold.status = "closed_empty";
      mold.progress = 0;
      mold.grace = 0;
      sfx.close();
      setToast("탄 붕어빵을 치웠어요. 다시 구워봅시다!");
      break;
  }

  renderGrill();
}

function handleFill() {
  if (!state.running) return;
  if (state.refillTarget) {
    sfx.error();
    setToast(`리필 중에는 반죽과 팥을 쓸 수 없어요! (${Math.ceil(state.refillLeft)}초 남음)`);
    return;
  }

  const targets = state.molds.filter(
    (m) => m.status === "open_empty" && isInWorkZone(m.index)
  );
  if (targets.length === 0) {
    sfx.error();
    setToast("작업 구역에서 먼저 빈 철판 구를 클릭해 열어주세요!");
    return;
  }

  let filledAny = 0;
  for (const m of targets) {
    if (state.batter <= 0 || state.redbean <= 0) {
      sfx.error();
      setToast(
        state.batter <= 0
          ? "반죽이 바닥났어요! 반죽통을 눌러 리필하세요 (10초)."
          : "팥이 바닥났어요! 팥통을 눌러 리필하세요 (10초)."
      );
      break;
    }
    state.batter -= 1;
    state.redbean -= 1;
    m.status = "open_filled";
    filledAny += 1;
  }

  if (filledAny > 0) {
    sfx.fill();
    setToast(`반죽+팥 ${filledAny}구 속채움 완료! 구를 클릭해 닫아주세요.`);
  }
  renderTubs();
  renderGrill();
}

function startRefill(target) {
  if (!state.running) return;
  if (state.refillTarget) {
    sfx.error();
    setToast("이미 리필 중이에요! 잠시만 기다려주세요.");
    return;
  }
  state.refillTarget = target;
  state.refillLeft = CONFIG.REFILL_LOCK_SEC;
  sfx.refillStart();
  setToast(
    `${target === "batter" ? "반죽통" : "팥통"} 리필 시작! 10초 동안 반죽과 팥을 사용할 수 없어요.`
  );
  renderTubs();
}

function sellRackItem(id) {
  if (!state.running) return;
  const idx = state.rack.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const [item] = state.rack.splice(idx, 1);
  const isCold = item.age >= CONFIG.COOL_SEC;

  if (isCold) {
    state.revenue += CONFIG.PRICE_COLD;
    state.sadCount += 1;
    sfx.coldSale();
    showCustomerReaction(false, "식어서 아쉬워요... ㅠㅠ (+500원)");
    setToast("식은 붕어빵이 팔렸어요. 손님이 울상을 지으며 돌아갑니다...");
  } else {
    state.revenue += CONFIG.PRICE_HOT;
    state.happyCount += 1;
    sfx.hotSale();
    showCustomerReaction(true, "바삭하고 따뜻해요! 최고! (+1,000원)");
    setToast("따뜻한 붕어빵 판매 완료! +1,000원");
  }

  renderHud();
  renderRack();
}

function sellBestRackItem() {
  if (state.rack.length === 0) {
    sfx.error();
    setToast("판매할 완성 붕어빵이 아직 없어요!");
    return;
  }
  // 가장 오래된 따뜻한 붕어빵부터 판매, 없으면 첫 번째
  const hotItems = state.rack.filter((it) => it.age < CONFIG.COOL_SEC);
  const target = hotItems.length > 0
    ? hotItems.sort((a, b) => b.age - a.age)[0]
    : state.rack[0];
  sellRackItem(target.id);
}

function showCustomerReaction(isHappy, msg) {
  state.customerReactTimer = 2.6;
  el.customerCard.classList.remove("react-happy", "react-sad");
  void el.customerCard.offsetWidth;
  el.customerCard.classList.add(isHappy ? "react-happy" : "react-sad");
  el.customerAvatar.className = `customer-avatar sprite-icon ${
    isHappy ? "icon-happy-lg" : "icon-sad-lg"
  }`;
  el.customerMsg.textContent = msg;
  el.customerDemand.textContent = isHappy ? "만족!" : "울상...";
}

// -------------------- Rendering --------------------
function renderHud() {
  const pct = Math.max(0, (state.timeLeft / CONFIG.SHIFT_SECONDS) * 100);
  el.timerFill.style.width = `${pct}%`;
  el.timerText.textContent = `${Math.ceil(state.timeLeft)}s`;
  el.revenueText.textContent = `${state.revenue.toLocaleString("ko-KR")}원`;
  el.happyCount.textContent = String(state.happyCount);
  el.sadCount.textContent = String(state.sadCount);
}

function renderGrill() {
  const deg = state.rotationStep * 30;
  el.grillWheel.style.transform = `rotate(${deg}deg)`;

  const normStep = ((state.rotationStep % 12) + 12) % 12;
  el.rotLabel.textContent = `${normStep === 0 ? 12 : normStep}시 기준`;

  const children = el.moldLayer.children;
  for (let i = 0; i < CONFIG.SLOTS; i++) {
    const mold = state.molds[i];
    const node = children[i];
    const inZone = isInWorkZone(i);

    node.className = `mold-slot ${mold.status} ${inZone ? "in-zone" : ""}`;
    // Counter-rotate slot content so labels & progress stay upright
    node.style.transform = `rotate(${-deg}deg)`;

    let icon = "●";
    let tag = inZone ? "열기" : "";
    let showBar = false;
    let barPct = 0;

    switch (mold.status) {
      case "closed_empty":
        icon = "⚪";
        tag = inZone ? "열기" : "닫힘";
        break;
      case "open_empty":
        icon = "🕳️";
        tag = inZone ? "속채움" : "열림";
        break;
      case "open_filled":
        icon = "🐟";
        tag = inZone ? "닫기" : "속채움";
        break;
      case "cooking_side1":
        icon = "🐟";
        tag = "앞면";
        showBar = true;
        barPct = Math.min(100, (mold.progress / CONFIG.COOK_SIDE1_SEC) * 100);
        break;
      case "ready_flip":
        icon = "🔄";
        tag = "뒤집기!";
        break;
      case "cooking_side2":
        icon = "🐟";
        tag = "뒷면";
        showBar = true;
        barPct = Math.min(100, (mold.progress / CONFIG.COOK_SIDE2_SEC) * 100);
        break;
      case "ready_open":
        icon = "✨";
        tag = "열기!";
        break;
      case "open_done":
        icon = "🐠";
        tag = "받침↑";
        break;
      case "burnt":
        icon = "💨";
        tag = "탐!";
        break;
    }

    node.innerHTML = `
      <span class="mold-icon">${icon}</span>
      <span class="mold-tag">${tag}</span>
      ${showBar ? `<span class="mold-progress"><span class="mold-progress-fill" style="width:${barPct}%"></span></span>` : ""}
    `;
  }
}

function renderRack() {
  el.rackGrid.innerHTML = "";
  el.rackCount.textContent = `${state.rack.length} / ${CONFIG.RACK_MAX}`;

  for (const item of state.rack) {
    const isCold = item.age >= CONFIG.COOL_SEC;
    const warmPct = Math.max(0, 100 - (item.age / CONFIG.COOL_SEC) * 100);
    const remainSec = Math.max(0, Math.ceil(CONFIG.COOL_SEC - item.age));

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `rack-item ${isCold ? "cold" : ""}`;
    btn.title = isCold ? "식음 - 클릭해 판매 (울상)" : "따뜻함 - 클릭해 판매";
    btn.innerHTML = `
      <span class="rack-badge">${isCold ? "식음" : `${remainSec}s`}</span>
      <span class="sprite-icon rack-fish-icon ${isCold ? "icon-fish-cold" : "icon-fish-hot"}"></span>
      <span class="rack-cool-bar">
        <span class="rack-cool-fill" style="width:${isCold ? 100 : warmPct}%"></span>
      </span>
    `;
    btn.addEventListener("click", () => sellRackItem(item.id));
    el.rackGrid.appendChild(btn);
  }
}

function renderTubs() {
  el.batterCount.textContent = `${state.batter} / ${CONFIG.BATTER_MAX}`;
  el.redbeanCount.textContent = `${state.redbean} / ${CONFIG.REDBEAN_MAX}`;
  el.batterBar.style.width = `${(state.batter / CONFIG.BATTER_MAX) * 100}%`;
  el.redbeanBar.style.width = `${(state.redbean / CONFIG.REDBEAN_MAX) * 100}%`;

  el.btnBatterTub.classList.toggle("empty", state.batter === 0 && !state.refillTarget);
  el.btnRedbeanTub.classList.toggle("empty", state.redbean === 0 && !state.refillTarget);

  const locked = Boolean(state.refillTarget);
  el.btnFill.disabled = locked;
  el.refillLockBadge.classList.toggle("hidden", !locked);
  if (locked) {
    el.refillLockBadge.textContent = `리필중 (${Math.ceil(state.refillLeft)}s)`;
  }

  el.batterOverlay.classList.toggle("hidden", state.refillTarget !== "batter");
  el.redbeanOverlay.classList.toggle("hidden", state.refillTarget !== "redbean");
  if (state.refillTarget === "batter") {
    el.batterOverlay.textContent = `${Math.ceil(state.refillLeft)}s`;
  } else if (state.refillTarget === "redbean") {
    el.redbeanOverlay.textContent = `${Math.ceil(state.refillLeft)}s`;
  }
}

// -------------------- Main Game Loop --------------------
function tick(now) {
  if (!state.running) return;
  const dt = Math.min(0.1, (now - state.lastTick) / 1000);
  state.lastTick = now;

  // Shift countdown
  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    endGame();
    return;
  }

  // Update refill timer
  if (state.refillTarget) {
    state.refillLeft -= dt;
    if (state.refillLeft <= 0) {
      const doneTarget = state.refillTarget;
      state.refillTarget = null;
      state.refillLeft = 0;
      if (doneTarget === "batter") state.batter = CONFIG.BATTER_MAX;
      if (doneTarget === "redbean") state.redbean = CONFIG.REDBEAN_MAX;
      sfx.refillDone();
      setToast(`${doneTarget === "batter" ? "반죽통" : "팥통"} 리필 완료! 다시 속채움 가능!`);
    }
    renderTubs();
  }

  // Update molds
  for (const mold of state.molds) {
    if (mold.status === "cooking_side1") {
      mold.progress += dt;
      if (mold.progress >= CONFIG.COOK_SIDE1_SEC) {
        mold.status = "ready_flip";
        mold.grace = 0;
        if (!mold.dinged) {
          mold.dinged = true;
          sfx.ding();
        }
      }
    } else if (mold.status === "cooking_side2") {
      mold.progress += dt;
      if (mold.progress >= CONFIG.COOK_SIDE2_SEC) {
        mold.status = "ready_open";
        mold.grace = 0;
        if (!mold.dinged) {
          mold.dinged = true;
          sfx.ding();
        }
      }
    } else if (mold.status === "ready_flip" || mold.status === "ready_open") {
      mold.grace += dt;
      if (mold.grace >= CONFIG.GRACE_BURN_SEC) {
        mold.status = "burnt";
        state.burntCount += 1;
        sfx.burn();
        setToast("앗! 붕어빵이 타버렸어요! 작업 구역으로 돌려 치워주세요.");
      }
    }
  }

  // Update cooling rack items
  for (const item of state.rack) {
    item.age += dt;
  }

  // Reset customer prompt after reaction
  if (state.customerReactTimer > 0) {
    state.customerReactTimer -= dt;
    if (state.customerReactTimer <= 0) {
      el.customerCard.classList.remove("react-happy", "react-sad");
      el.customerAvatar.className = "customer-avatar sprite-icon icon-happy-lg";
      el.customerMsg.textContent = "따뜻한 붕어빵 주세요!";
      el.customerDemand.textContent = "대기중";
    }
  }

  renderHud();
  renderGrill();
  renderRack();

  state.rafId = requestAnimationFrame(tick);
}

// -------------------- Lifecycle --------------------
function startGame() {
  state.running = true;
  state.timeLeft = CONFIG.SHIFT_SECONDS;
  state.rotationStep = 0;
  state.revenue = 0;
  state.happyCount = 0;
  state.sadCount = 0;
  state.burntCount = 0;
  state.batter = CONFIG.BATTER_MAX;
  state.redbean = CONFIG.REDBEAN_MAX;
  state.refillTarget = null;
  state.refillLeft = 0;
  state.molds = createEmptyMolds();
  state.rack = [];
  state.customerReactTimer = 0;

  el.howtoModal.classList.add("hidden");
  el.resultModal.classList.add("hidden");
  el.titleScreen.classList.remove("active");
  el.gameScreen.classList.add("active");

  setToast("아래 주황색 작업 구역의 철판 구를 눌러 열어보세요!");
  renderHud();
  renderGrill();
  renderRack();
  renderTubs();

  state.lastTick = performance.now();
  if (state.rafId) cancelAnimationFrame(state.rafId);
  state.rafId = requestAnimationFrame(tick);
}

function endGame() {
  state.running = false;
  if (state.rafId) cancelAnimationFrame(state.rafId);
  el.resRevenue.textContent = `${state.revenue.toLocaleString("ko-KR")}원`;
  el.resHappy.textContent = `${state.happyCount}마리`;
  el.resSad.textContent = `${state.sadCount}마리`;
  el.resBurnt.textContent = `${state.burntCount}마리`;
  el.resultModal.classList.remove("hidden");
  renderHud();
}

// -------------------- Event Binding --------------------
el.btnStart.addEventListener("click", startGame);
el.btnHowto.addEventListener("click", () => el.howtoModal.classList.remove("hidden"));
el.btnCloseHowto.addEventListener("click", () => el.howtoModal.classList.add("hidden"));
el.btnHowtoStart.addEventListener("click", startGame);
el.btnRetry.addEventListener("click", startGame);
el.btnToTitle.addEventListener("click", () => {
  el.resultModal.classList.add("hidden");
  el.gameScreen.classList.remove("active");
  el.titleScreen.classList.add("active");
});

el.btnRotCcw.addEventListener("click", () => rotateWheel(-1));
el.btnRotCw.addEventListener("click", () => rotateWheel(1));
el.btnFill.addEventListener("click", handleFill);
el.btnBatterTub.addEventListener("click", () => startRefill("batter"));
el.btnRedbeanTub.addEventListener("click", () => startRefill("redbean"));
el.btnSellBest.addEventListener("click", sellBestRackItem);

window.addEventListener("keydown", (e) => {
  if (!state.running) return;
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    rotateWheel(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    rotateWheel(1);
  } else if (e.code === "Space") {
    e.preventDefault();
    handleFill();
  }
});

// Initialize
buildMoldElements();

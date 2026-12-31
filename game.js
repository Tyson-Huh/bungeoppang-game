// =============================================================
// 붕어빵 장사 v2 — 아줌마 POV / 반-3D 12구 철판 / 뒤집기 제거 / 3종 반죽
// =============================================================

const FLAVORS = {
  redbean: { key: "redbean", label: "팥반죽", short: "팥", emoji: "🫘", max: 8 },
  pizza:   { key: "pizza",   label: "피자반죽", short: "피자", emoji: "🍕", max: 8 },
  custard: { key: "custard", label: "슈크림", short: "슈", emoji: "🍮", max: 8 },
};
const FLAVOR_KEYS = Object.keys(FLAVORS);

const CONFIG = {
  SHIFT_SECONDS: 120,
  SLOTS: 12,
  COOK_SEC: 6.0,         // 뒤집기 제거 -> 단일 조리 게이지
  BURN_GRACE_SEC: 9.0,   // 완성 후 방치 시 타는 시간
  COOL_SEC: 20.0,        // 완성 받침에서 식는 시간
  REFILL_SEC: 10.0,      // 반죽 리필 시간
  PRICE_HOT: 1000,
  PRICE_COLD: 500,
  TIP_BONUS: 500,        // 주문 완납 보너스
  RACK_MAX: 12,
  MAX_CUSTOMERS: 4,
  SPAWN_INTERVAL: 6.5,
  PATIENCE_BASE: 36,     // 손님 기본 대기 시간(초)
  WORK_POSITIONS: [5, 6, 7], // 하단 주황색 작업 구역 (3슬롯)
};

// -------------------- Sound FX (Web Audio API) --------------------
let audioCtx = null;
function playTone(freq, dur = 0.08, type = "triangle", vol = 0.07, slide = null) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (slide !== null) osc.frequency.exponentialRampToValueAtTime(slide, audioCtx.currentTime + dur);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch { /* ignore */ }
}
const sfx = {
  rotate: () => playTone(310, 0.055, "square", 0.04, 240),
  open: () => playTone(520, 0.07, "triangle", 0.07, 680),
  close: () => playTone(360, 0.07, "triangle", 0.07, 230),
  fill: () => playTone(280, 0.14, "sine", 0.08, 460),
  ding: () => { playTone(880, 0.11, "sine", 0.07); setTimeout(() => playTone(1174, 0.16, "sine", 0.06), 70); },
  serveHot: () => { playTone(660, 0.09, "triangle", 0.08); setTimeout(() => playTone(988, 0.14, "triangle", 0.08), 70); },
  serveCold: () => playTone(300, 0.24, "sawtooth", 0.05, 180),
  burn: () => playTone(150, 0.22, "sawtooth", 0.06, 95),
  leave: () => playTone(240, 0.28, "sawtooth", 0.05, 140),
  refill: () => playTone(420, 0.11, "square", 0.05, 320),
  refillDone: () => { playTone(587, 0.09, "sine", 0.07); setTimeout(() => playTone(880, 0.14, "sine", 0.07), 80); },
  error: () => playTone(180, 0.1, "square", 0.045),
};

// -------------------- State --------------------
const state = {
  running: false,
  timeLeft: CONFIG.SHIFT_SECONDS,
  rotationStep: 0,
  revenue: 0,
  happyCount: 0,
  sadCount: 0,
  burntCount: 0,
  selectedFlavor: "redbean",
  tubs: {
    redbean: { count: 8, refillLeft: 0 },
    pizza:   { count: 8, refillLeft: 0 },
    custard: { count: 8, refillLeft: 0 },
  },
  molds: [],
  rack: [],
  customers: [],
  spawnTimer: 1.5,
  nextCustId: 1,
  lastTick: 0,
  rafId: null,
};

const CUSTOMER_FACES = ["🧒", "👧", "🧑", "👩", "🧔", "👴", "👵", "👦"];

function createEmptyMolds() {
  return Array.from({ length: CONFIG.SLOTS }, (_, i) => ({
    index: i,
    status: "closed_empty", // closed_empty | open_empty | open_filled | cooking | ready_open | open_done | burnt
    flavor: null,
    progress: 0,
    grace: 0,
    dinged: false,
  }));
}

function createRandomCustomer() {
  const totalQty = 1 + Math.floor(Math.random() * 4); // 1~4개 랜덤
  const items = [];
  for (let i = 0; i < totalQty; i++) {
    const fl = FLAVOR_KEYS[Math.floor(Math.random() * FLAVOR_KEYS.length)];
    items.push({ flavor: fl, done: false });
  }
  const patienceMax = CONFIG.PATIENCE_BASE + totalQty * 8;
  return {
    id: state.nextCustId++,
    face: CUSTOMER_FACES[Math.floor(Math.random() * CUSTOMER_FACES.length)],
    items,
    patience: patienceMax,
    patienceMax,
  };
}

// -------------------- DOM --------------------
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

  revenueText: document.getElementById("revenue-text"),
  activeOrderBadges: document.getElementById("active-order-badges"),
  timerFill: document.getElementById("timer-fill"),
  timerText: document.getElementById("timer-text"),
  happyCount: document.getElementById("happy-count"),
  sadCount: document.getElementById("sad-count"),
  customerQueue: document.getElementById("customer-queue"),
  statusToast: document.getElementById("status-toast"),

  grillWheel: document.getElementById("grill-wheel"),
  moldLayer: document.getElementById("mold-layer"),
  btnRotCcw: document.getElementById("btn-rot-ccw"),
  btnRotCw: document.getElementById("btn-rot-cw"),
  rotLabel: document.getElementById("rot-label"),

  rackGrid: document.getElementById("rack-grid"),
  rackCount: document.getElementById("rack-count"),
  btnSell: document.getElementById("btn-sell"),

  btnFill: document.getElementById("btn-fill"),
  fillFlavorLabel: document.getElementById("fill-flavor-label"),

  resRevenue: document.getElementById("res-revenue"),
  resHappy: document.getElementById("res-happy"),
  resSad: document.getElementById("res-sad"),
  resBurnt: document.getElementById("res-burnt"),
};

// -------------------- Helpers --------------------
function setToast(msg) { el.statusToast.textContent = msg; }

function getVisualPos(moldIndex) {
  return ((moldIndex + state.rotationStep) % CONFIG.SLOTS + CONFIG.SLOTS) % CONFIG.SLOTS;
}
function isInWorkZone(moldIndex) {
  return CONFIG.WORK_POSITIONS.includes(getVisualPos(moldIndex));
}

function buildMoldElements() {
  el.moldLayer.innerHTML = "";
  const rPct = 36.5; // radius as % of wheel
  for (let i = 0; i < CONFIG.SLOTS; i++) {
    const rad = ((i * 30) - 90) * (Math.PI / 180);
    const leftPct = 50 + Math.cos(rad) * rPct;
    const topPct = 50 + Math.sin(rad) * rPct;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mold-slot";
    btn.style.left = `${leftPct}%`;
    btn.style.top = `${topPct}%`;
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

// -------------------- Actions --------------------
function selectFlavor(key) {
  state.selectedFlavor = key;
  renderTubs();
}

function startRefill(key) {
  if (!state.running) return;
  const tub = state.tubs[key];
  if (tub.refillLeft > 0) return;
  tub.refillLeft = CONFIG.REFILL_SEC;
  sfx.refill();
  setToast(`${FLAVORS[key].label} 리필 시작! (10초 동안 사용 불가)`);
  renderTubs();
}

function handleMoldClick(index) {
  if (!state.running) return;
  const mold = state.molds[index];
  if (!isInWorkZone(index)) {
    sfx.error();
    setToast("철판을 돌려 주황색 작업 구역으로 가져온 뒤 클릭하세요!");
    return;
  }

  switch (mold.status) {
    case "closed_empty":
      mold.status = "open_empty";
      sfx.open();
      setToast("열림! 오른쪽 [속채움] 버튼(Space)으로 선택한 반죽을 넣어주세요.");
      break;
    case "open_empty":
      mold.status = "closed_empty";
      sfx.close();
      setToast("빈 틀을 닫았습니다.");
      break;
    case "open_filled":
      mold.status = "cooking";
      mold.progress = 0;
      mold.grace = 0;
      mold.dinged = false;
      sfx.close();
      setToast(`${FLAVORS[mold.flavor].short} 붕어빵 굽는 중! (뒤집기 없이 한 번에 완성)`);
      break;
    case "cooking":
      sfx.error();
      setToast("굽는 중입니다! 게이지가 다 찰 때까지 기다려주세요.");
      break;
    case "ready_open":
      mold.status = "open_done";
      sfx.open();
      setToast("완성! 한 번 더 누르면 완성 받침으로 올려요!");
      break;
    case "open_done":
      if (state.rack.length >= CONFIG.RACK_MAX) {
        sfx.error();
        setToast("완성 받침이 가득 찼어요! 먼저 판매해주세요.");
        return;
      }
      state.rack.push({ id: Date.now() + Math.random(), flavor: mold.flavor, age: 0 });
      mold.status = "closed_empty";
      mold.flavor = null;
      mold.progress = 0;
      mold.grace = 0;
      sfx.close();
      setToast("완성 받침에 올렸어요! 20초 안에 판매하세요.");
      renderRack();
      break;
    case "burnt":
      mold.status = "closed_empty";
      mold.flavor = null;
      mold.progress = 0;
      mold.grace = 0;
      sfx.close();
      setToast("탄 붕어빵을 치웠습니다.");
      break;
  }
  renderGrill();
}

function handleFill() {
  if (!state.running) return;
  const fl = state.selectedFlavor;
  const tub = state.tubs[fl];
  if (tub.refillLeft > 0) {
    sfx.error();
    setToast(`${FLAVORS[fl].label} 리필 중 (${Math.ceil(tub.refillLeft)}s)! 다른 맛을 쓰세요.`);
    return;
  }
  const openSlots = state.molds.filter((m) => m.status === "open_empty" && isInWorkZone(m.index));
  if (openSlots.length === 0) {
    sfx.error();
    setToast("먼저 작업 구역의 빈 틀을 클릭해 열어주세요!");
    return;
  }
  let filled = 0;
  for (const m of openSlots) {
    if (tub.count <= 0) {
      sfx.error();
      setToast(`${FLAVORS[fl].label} 소진! [리필]을 눌러 채워주세요.`);
      break;
    }
    tub.count -= 1;
    m.flavor = fl;
    m.status = "open_filled";
    filled += 1;
  }
  if (filled > 0) {
    sfx.fill();
    setToast(`${FLAVORS[fl].short} 반죽 ${filled}구 채움! 틀을 클릭해 닫아주세요.`);
  }
  renderTubs();
  renderGrill();
}

function tryServeRackItem(itemId = null) {
  if (!state.running) return;
  if (state.customers.length === 0) {
    sfx.error();
    setToast("기다리는 손님이 아직 없어요!");
    return;
  }
  const front = state.customers[0];

  let rackIdx = -1;
  let orderIdx = -1;

  if (itemId !== null) {
    rackIdx = state.rack.findIndex((it) => it.id === itemId);
    if (rackIdx !== -1) {
      const targetFlavor = state.rack[rackIdx].flavor;
      orderIdx = front.items.findIndex((o) => !o.done && o.flavor === targetFlavor);
    }
  } else {
    // Auto-pick best matching warm item for front customer
    const needed = front.items.filter((o) => !o.done).map((o) => o.flavor);
    const matching = state.rack
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => needed.includes(it.flavor))
      .sort((a, b) => {
        const aCold = a.it.age >= CONFIG.COOL_SEC ? 1 : 0;
        const bCold = b.it.age >= CONFIG.COOL_SEC ? 1 : 0;
        if (aCold !== bCold) return aCold - bCold;
        return b.it.age - a.it.age;
      });
    if (matching.length > 0) {
      rackIdx = matching[0].idx;
      const fl = state.rack[rackIdx].flavor;
      orderIdx = front.items.findIndex((o) => !o.done && o.flavor === fl);
    }
  }

  if (rackIdx === -1 || orderIdx === -1) {
    sfx.error();
    const needText = front.items.filter((o) => !o.done).map((o) => FLAVORS[o.flavor].short).join(", ");
    setToast(`맨 앞 손님 주문(${needText})과 맞는 붕어빵이 받침에 없어요!`);
    return;
  }

  const [item] = state.rack.splice(rackIdx, 1);
  front.items[orderIdx].done = true;
  const isCold = item.age >= CONFIG.COOL_SEC;

  if (isCold) {
    state.revenue += CONFIG.PRICE_COLD;
    state.sadCount += 1;
    sfx.serveCold();
    setToast(`식은 ${FLAVORS[item.flavor].short} 전달... 손님이 울상을 짓습니다 (+500원)`);
  } else {
    state.revenue += CONFIG.PRICE_HOT;
    sfx.serveHot();
    setToast(`따뜻한 ${FLAVORS[item.flavor].short} 전달! (+1,000원)`);
  }

  // Check if front customer order is complete
  if (front.items.every((o) => o.done)) {
    state.customers.shift();
    state.happyCount += 1;
    state.revenue += CONFIG.TIP_BONUS;
    setToast(`주문 완료! 보너스 +${CONFIG.TIP_BONUS}원 🎉`);
    if (state.customers.length === 0) state.customers.push(createRandomCustomer());
  }

  renderHud();
  renderCustomers();
  renderRack();
}

// -------------------- Rendering --------------------
function renderHud() {
  const mm = Math.floor(state.timeLeft / 60);
  const ss = String(Math.floor(state.timeLeft % 60)).padStart(2, "0");
  el.timerText.textContent = `${mm}:${ss}`;
  el.timerFill.style.width = `${Math.max(0, (state.timeLeft / CONFIG.SHIFT_SECONDS) * 100)}%`;
  el.revenueText.textContent = `${state.revenue.toLocaleString("ko-KR")}원`;
  el.happyCount.textContent = String(state.happyCount);
  el.sadCount.textContent = String(state.sadCount);

  if (state.customers.length === 0) {
    el.activeOrderBadges.innerHTML = `<span class="muted">손님 대기중</span>`;
  } else {
    const front = state.customers[0];
    el.activeOrderBadges.innerHTML = front.items
      .map((o) => `<span class="order-pill ${o.flavor} ${o.done ? "done" : ""}">${FLAVORS[o.flavor].short}</span>`)
      .join("");
  }
}

function renderCustomers() {
  el.customerQueue.innerHTML = "";
  state.customers.forEach((c, idx) => {
    const pct = Math.max(0, (c.patience / c.patienceMax) * 100);
    const card = document.createElement("div");
    card.className = `cust-card ${idx === 0 ? "front" : ""} ${pct < 28 ? "urgent" : ""}`;
    const orderHtml = c.items
      .map((o) => `<span class="order-pill ${o.flavor} ${o.done ? "done" : ""}">${FLAVORS[o.flavor].short}</span>`)
      .join("");
    card.innerHTML = `
      <div class="cust-top">
        <span class="cust-face">${c.face}</span>
        <span class="cust-qty">${c.items.length}개</span>
      </div>
      <div class="cust-order-mini">${orderHtml}</div>
      <div class="cust-patience">
        <div class="cust-patience-fill" style="width:${pct}%"></div>
      </div>
    `;
    el.customerQueue.appendChild(card);
  });
}

function renderGrill() {
  const deg = state.rotationStep * 30;
  el.grillWheel.style.transform = `rotate(${deg}deg)`;
  const norm = ((state.rotationStep % 12) + 12) % 12;
  el.rotLabel.textContent = `${norm === 0 ? 12 : norm}시 기준`;

  const children = el.moldLayer.children;
  for (let i = 0; i < CONFIG.SLOTS; i++) {
    const m = state.molds[i];
    const node = children[i];
    const inZone = isInWorkZone(i);
    node.className = `mold-slot ${m.status} ${inZone ? "in-zone" : ""}`;
    node.style.transform = `rotate(${-deg}deg)`;

    let emoji = "⚪";
    let tag = inZone ? "열기" : "";
    let showBar = false;
    let barPct = 0;

    if (m.status === "open_empty") {
      emoji = "🕳️";
      tag = inZone ? "속채움" : "열림";
    } else if (m.status === "open_filled") {
      emoji = FLAVORS[m.flavor].emoji;
      tag = inZone ? "닫기" : FLAVORS[m.flavor].short;
    } else if (m.status === "cooking") {
      emoji = FLAVORS[m.flavor].emoji;
      tag = FLAVORS[m.flavor].short;
      showBar = true;
      barPct = Math.min(100, (m.progress / CONFIG.COOK_SEC) * 100);
    } else if (m.status === "ready_open") {
      emoji = "✨";
      tag = `${FLAVORS[m.flavor].short} 열기!`;
    } else if (m.status === "open_done") {
      emoji = "🐟";
      tag = `${FLAVORS[m.flavor].short} 받침↑`;
    } else if (m.status === "burnt") {
      emoji = "💨";
      tag = "탐!";
    }

    node.innerHTML = `
      <span class="mold-emoji">${emoji}</span>
      <span class="mold-tag">${tag}</span>
      ${showBar ? `<span class="mold-bar"><span class="mold-bar-fill" style="width:${barPct}%"></span></span>` : ""}
    `;
  }
}

function renderRack() {
  el.rackGrid.innerHTML = "";
  el.rackCount.textContent = `${state.rack.length} / ${CONFIG.RACK_MAX}`;
  for (const item of state.rack) {
    const isCold = item.age >= CONFIG.COOL_SEC;
    const warmPct = Math.max(0, 100 - (item.age / CONFIG.COOL_SEC) * 100);
    const remain = Math.max(0, Math.ceil(CONFIG.COOL_SEC - item.age));
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `rack-item ${isCold ? "cold" : ""}`;
    btn.innerHTML = `
      <span class="sec-badge">${isCold ? "식음" : `${remain}s`}</span>
      <span style="font-size:18px;line-height:1;">${isCold ? "🥶" : "🐟"}</span>
      <span class="fl-tag ${item.flavor}">${FLAVORS[item.flavor].short}</span>
      <span class="age-bar"><span class="age-fill" style="width:${isCold ? 100 : warmPct}%"></span></span>
    `;
    btn.addEventListener("click", () => tryServeRackItem(item.id));
    el.rackGrid.appendChild(btn);
  }
}

function renderTubs() {
  for (const key of FLAVOR_KEYS) {
    const tub = state.tubs[key];
    const card = document.getElementById(`tub-${key}`);
    const cnt = document.getElementById(`cnt-${key}`);
    const bar = document.getElementById(`bar-${key}`);
    const ov = document.getElementById(`ov-${key}`);
    card.classList.toggle("selected", state.selectedFlavor === key);
    card.classList.toggle("empty", tub.count === 0 && tub.refillLeft <= 0);
    cnt.textContent = `${tub.count}/${FLAVORS[key].max}`;
    bar.style.width = `${(tub.count / FLAVORS[key].max) * 100}%`;
    ov.classList.toggle("hidden", tub.refillLeft <= 0);
    if (tub.refillLeft > 0) ov.textContent = `${Math.ceil(tub.refillLeft)}s`;
  }
  const sel = state.selectedFlavor;
  const locked = state.tubs[sel].refillLeft > 0;
  el.btnFill.disabled = locked;
  el.fillFlavorLabel.textContent = locked
    ? `${FLAVORS[sel].label} 리필중...`
    : `선택: ${FLAVORS[sel].label} (Space)`;
}

// -------------------- Main Loop --------------------
function tick(now) {
  if (!state.running) return;
  const dt = Math.min(0.1, (now - state.lastTick) / 1000);
  state.lastTick = now;

  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    endGame();
    return;
  }

  // Spawn customers
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    state.spawnTimer = CONFIG.SPAWN_INTERVAL;
    if (state.customers.length < CONFIG.MAX_CUSTOMERS) {
      state.customers.push(createRandomCustomer());
    }
  }

  // Update customer patience
  for (let i = state.customers.length - 1; i >= 0; i--) {
    const c = state.customers[i];
    c.patience -= dt * (i === 0 ? 1 : 0.65);
    if (c.patience <= 0) {
      state.customers.splice(i, 1);
      state.sadCount += 1;
      sfx.leave();
      setToast("손님이 기다리다 지쳐 떠났어요... 😢");
    }
  }

  // Update tub refills
  for (const key of FLAVOR_KEYS) {
    const tub = state.tubs[key];
    if (tub.refillLeft > 0) {
      tub.refillLeft -= dt;
      if (tub.refillLeft <= 0) {
        tub.refillLeft = 0;
        tub.count = FLAVORS[key].max;
        sfx.refillDone();
        setToast(`${FLAVORS[key].label} 리필 완료!`);
      }
    }
  }

  // Update molds (single continuous cooking gauge - NO flip!)
  for (const m of state.molds) {
    if (m.status === "cooking") {
      m.progress += dt;
      if (m.progress >= CONFIG.COOK_SEC) {
        m.status = "ready_open";
        m.grace = 0;
        if (!m.dinged) { m.dinged = true; sfx.ding(); }
      }
    } else if (m.status === "ready_open") {
      m.grace += dt;
      if (m.grace >= CONFIG.BURN_GRACE_SEC) {
        m.status = "burnt";
        state.burntCount += 1;
        sfx.burn();
        setToast("앗! 붕어빵이 타버렸어요! 작업 구역으로 돌려 치워주세요.");
      }
    }
  }

  // Update rack cooling
  for (const item of state.rack) item.age += dt;

  renderHud();
  renderCustomers();
  renderGrill();
  renderRack();
  renderTubs();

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
  state.selectedFlavor = "redbean";
  for (const key of FLAVOR_KEYS) state.tubs[key] = { count: FLAVORS[key].max, refillLeft: 0 };
  state.molds = createEmptyMolds();
  state.rack = [];
  state.customers = [createRandomCustomer(), createRandomCustomer()];
  state.spawnTimer = CONFIG.SPAWN_INTERVAL;

  el.howtoModal.classList.add("hidden");
  el.resultModal.classList.add("hidden");
  el.titleScreen.classList.remove("active");
  el.gameScreen.classList.add("active");

  setToast("작업 구역의 철판 틀을 눌러 열고, 팥/피자/슈를 골라 속채움하세요!");
  renderHud();
  renderCustomers();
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
  el.resHappy.textContent = `${state.happyCount}명`;
  el.resSad.textContent = `${state.sadCount}건`;
  el.resBurnt.textContent = `${state.burntCount}마리`;
  el.resultModal.classList.remove("hidden");
  renderHud();
}

// -------------------- Events --------------------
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
el.btnSell.addEventListener("click", () => tryServeRackItem(null));

document.querySelectorAll("[data-select]").forEach((btn) => {
  btn.addEventListener("click", () => selectFlavor(btn.dataset.select));
});
document.querySelectorAll("[data-refill]").forEach((btn) => {
  btn.addEventListener("click", () => startRefill(btn.dataset.refill));
});

window.addEventListener("keydown", (e) => {
  if (!state.running) return;
  if (e.key === "ArrowLeft") { e.preventDefault(); rotateWheel(-1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); rotateWheel(1); }
  else if (e.code === "Space") { e.preventDefault(); handleFill(); }
  else if (e.key === "1") selectFlavor("redbean");
  else if (e.key === "2") selectFlavor("pizza");
  else if (e.key === "3") selectFlavor("custard");
});

buildMoldElements();

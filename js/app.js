(function () {
  const STORAGE_KEY = "taichung_family_trip_2027_v2";
  const DAY_COLORS = {
    1: "#C86D51", // 陶土暖橘
    2: "#3D5A47", // 森林鼠尾草綠
    3: "#3B5B78", // 沉靜靛藍
    4: "#7A5374"  // 溫潤梅紫
  };

  const STEPS = [
    { id: 0, short: "起點", label: "0. 起點選擇" },
    { id: 1, short: "出發與住宿", label: "1. 去程與住宿" },
    { id: 2, short: "Day 1", label: "2. Day 1（1/27 三）", day: 1 },
    { id: 3, short: "Day 2", label: "3. Day 2（1/28 四）", day: 2 },
    { id: 4, short: "Day 3", label: "4. Day 3（1/29 五）", day: 3 },
    { id: 5, short: "Day 4＋回程", label: "5. Day 4＋回台東", day: 4 },
    { id: 6, short: "總覽與分享", label: "6. 旅程總覽" }
  ];

  // State
  let state = {
    step: 0,
    startedMode: null, // 'blank' or templateId
    hotelId: "caowudao",
    outboundId: "out-306",
    inboundId: "in-317",
    rainOnly: false,
    dayBuckets: { 1: [], 2: [], 3: [], 4: [] },
    wishes: {
      "green-museumbrary": ["dad", "mom"],
      "nmns": ["son"]
    },
    customSpots: []
  };

  // Ephemeral UI state per day
  let ui = {
    activeZoneByDay: { 1: "central", 2: "shuinan", 3: "west", 4: "central" },
    searchQuery: "",
    overviewDayFilter: "all"
  };

  let activeMap = null;
  let routeSeq = 0;
  const routeCache = new Map();

  // Helpers
  function allSpots() {
    return window.INITIAL_SPOTS.concat(state.customSpots || []);
  }

  function spotById(id) {
    return allSpots().find((s) => s.id === id);
  }

  function getHotel() {
    return (
      window.TRIP_CONFIG.hotelOptions.find((h) => h.id === state.hotelId) ||
      window.TRIP_CONFIG.hotelOptions[0]
    );
  }

  function getOutbound() {
    return (
      window.TRANSIT_DATA.outboundOptions.find((o) => o.id === state.outboundId) ||
      window.TRANSIT_DATA.outboundOptions[1]
    );
  }

  function getInbound() {
    return (
      window.TRANSIT_DATA.inboundOptions.find((o) => o.id === state.inboundId) ||
      window.TRANSIT_DATA.inboundOptions[1]
    );
  }

  function getTransitFares() {
    const f = window.TRANSIT_DATA.fares;
    const traRound = (f.traAdult * 2 + f.traChild) * 2;
    const hsrRound = (f.hsrAdult * 2 + f.hsrChild) * 2;
    return { traRound, hsrRound, total: traRound + hsrRound };
  }

  function getAssignedDay(spotId) {
    for (const d of [1, 2, 3, 4]) {
      if ((state.dayBuckets[d] || []).includes(spotId)) return d;
    }
    return null;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // Persistence & Share Link
  function encodeState(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeState(str) {
    const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function loadState() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#state=")) {
      try {
        const parsed = decodeState(hash.slice(7));
        if (parsed && parsed.dayBuckets) {
          state = { ...state, ...parsed };
          saveState();
          showToast("✨ 已載入家人分享的台中旅程規劃！");
          return;
        }
      } catch (e) {}
    }
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.dayBuckets) {
          state = { ...state, ...parsed };
        }
      }
    } catch (e) {}
  }

  function computeItinerary() {
    const bucketsObj = { 1: [], 2: [], 3: [], 4: [] };
    for (const d of [1, 2, 3, 4]) {
      bucketsObj[d] = (state.dayBuckets[d] || []).map(spotById).filter(Boolean);
    }
    const outOpt = getOutbound();
    const inOpt = getInbound();
    return window.TripPlanner.buildItineraryDetails(
      bucketsObj,
      getHotel(),
      window.TRIP_CONFIG.hsrStation,
      outOpt.hsrArrive,
      inOpt.hsrDepart
    );
  }

  // Mutations
  function applyBlankStart() {
    state.startedMode = "blank";
    state.dayBuckets = { 1: [], 2: [], 3: [], 4: [] };
    state.step = 1;
    saveState();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast("📝 已建立空白旅帳，從出發時間與住宿開始一步步挑吧！");
  }

  function applyTemplate(tplId) {
    const tpl = window.TRIP_CONFIG.templates.find((t) => t.id === tplId);
    if (!tpl) return;
    state.startedMode = tpl.id;
    state.hotelId = tpl.hotelId;
    state.outboundId = tpl.outboundId;
    state.inboundId = tpl.inboundId;
    state.dayBuckets = {
      1: [...tpl.dayBuckets[1]],
      2: [...tpl.dayBuckets[2]],
      3: [...tpl.dayBuckets[3]],
      4: [...tpl.dayBuckets[4]]
    };
    state.step = 1;
    saveState();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast(`✨ 已套用「${tpl.title}」，接下來可逐日自由微調！`);
  }

  function addSpotToDay(spotId, dayNum) {
    // 防止重複：先從其他天移除
    const prevDay = getAssignedDay(spotId);
    if (prevDay && prevDay !== dayNum) {
      state.dayBuckets[prevDay] = state.dayBuckets[prevDay].filter((id) => id !== spotId);
    }
    if (!state.dayBuckets[dayNum].includes(spotId)) {
      state.dayBuckets[dayNum].push(spotId);
      optimizeSingleDay(dayNum, false);
    }
    saveState();
    render();
    const name = spotById(spotId)?.name || "";
    showToast(prevDay && prevDay !== dayNum ? `已將「${name}」從 Day ${prevDay} 移到 Day ${dayNum}` : `✓ 已將「${name}」加入 Day ${dayNum}`);
  }

  function removeSpotFromDay(spotId, dayNum) {
    state.dayBuckets[dayNum] = state.dayBuckets[dayNum].filter((id) => id !== spotId);
    saveState();
    render();
    showToast(`已從 Day ${dayNum} 移除「${spotById(spotId)?.name || ""}」`);
  }

  function optimizeSingleDay(dayNum, toast = true) {
    const hotel = getHotel();
    const hsr = window.TRIP_CONFIG.hsrStation;
    const spots = (state.dayBuckets[dayNum] || []).map(spotById).filter(Boolean);
    const ordered = window.TripPlanner.optimizeDayOrder(
      spots,
      dayNum === 1 ? hsr : hotel,
      dayNum === 4 ? hsr : hotel
    );
    state.dayBuckets[dayNum] = ordered.map((s) => s.id);
    if (toast) {
      saveState();
      render();
      showToast(`✨ 已為 Day ${dayNum} 排出最順遊順序！`);
    }
  }

  function reorderInDay(dayNum, idx, delta) {
    const arr = state.dayBuckets[dayNum];
    const target = idx + delta;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    saveState();
    render();
  }

  function clearDay(dayNum) {
    if ((state.dayBuckets[dayNum] || []).length === 0) return;
    state.dayBuckets[dayNum] = [];
    saveState();
    render();
    showToast(`已清空 Day ${dayNum}，可重新從空白挑選！`);
  }

  function executeFixAction(action) {
    if (!action) return;
    if (action.type === "move_day") {
      addSpotToDay(action.spotId, action.toDay);
    } else if (action.type === "optimize_day") {
      optimizeSingleDay(action.day, true);
    } else if (action.type === "move_first") {
      const arr = state.dayBuckets[action.day].filter((id) => id !== action.spotId);
      arr.unshift(action.spotId);
      state.dayBuckets[action.day] = arr;
      saveState();
      render();
      showToast("✓ 已調至本日第 1 站！");
    }
  }

  function toggleWish(spotId, member) {
    if (!state.wishes[spotId]) state.wishes[spotId] = [];
    const idx = state.wishes[spotId].indexOf(member);
    if (idx === -1) state.wishes[spotId].push(member);
    else state.wishes[spotId].splice(idx, 1);
    saveState();
    render();
  }

  function goToStep(stepId) {
    state.step = Math.max(0, Math.min(6, stepId));
    // 進入某一天時，若當天已有景點就自動切換到第一個景點的生活圈，讓焦點清楚
    const meta = STEPS.find((s) => s.id === state.step);
    if (meta && meta.day) {
      const ids = state.dayBuckets[meta.day] || [];
      if (ids.length > 0) {
        const firstSpot = spotById(ids[0]);
        if (firstSpot) ui.activeZoneByDay[meta.day] = window.TripPlanner.getZoneBucket(firstSpot);
      }
    }
    saveState();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Render Top Stepper & Bottom Nav
  function renderChrome(itinerary) {
    const bar = document.getElementById("stepperBar");
    bar.innerHTML = STEPS.map((s, idx) => {
      const dayObj = s.day ? itinerary.days.find((d) => d.day === s.day) : null;
      const countHtml = dayObj ? `<span class="step-count">${dayObj.items.length}</span>` : "";
      const alertDot = dayObj && dayObj.alerts.length > 0 ? `<span class="step-alert-dot" title="本日有提醒待確認"></span>` : "";
      return `
        <button class="step-pill ${state.step === s.id ? "active" : ""}" data-go-step="${s.id}">
          ${s.label} ${countHtml} ${alertDot}
        </button>
        ${idx < STEPS.length - 1 ? `<span class="step-sep">›</span>` : ""}
      `;
    }).join("");

    bar.querySelectorAll("[data-go-step]").forEach((btn) => {
      btn.addEventListener("click", () => goToStep(Number(btn.dataset.goStep)));
    });

    const rainBtn = document.getElementById("btnRainToggle");
    rainBtn.classList.toggle("active", state.rainOnly);
    rainBtn.textContent = state.rainOnly ? "☔ 僅顯示室內雨備（開）" : "☔ 雨天備案篩選";

    const prevBtn = document.getElementById("btnPrevStep");
    const nextBtn = document.getElementById("btnNextStep");
    const statusEl = document.getElementById("bottomStatus");

    prevBtn.style.visibility = state.step === 0 ? "hidden" : "visible";
    if (state.step === 6) {
      nextBtn.textContent = "🖨️ 列印這份旅帳";
      nextBtn.onclick = () => window.print();
    } else {
      const nextStepObj = STEPS[state.step + 1];
      nextBtn.textContent = `下一步：${nextStepObj.short} →`;
      nextBtn.onclick = () => goToStep(state.step + 1);
    }
    prevBtn.onclick = () => goToStep(state.step - 1);

    const outOpt = getOutbound();
    const inOpt = getInbound();
    statusEl.innerHTML = `已選 <strong>${itinerary.summary.totalSpots} 站</strong> ｜ 去程 ${outOpt.traDepart} 臺東出發 ➔ 回程 ${inOpt.traArrive} 回到臺東 ${
      itinerary.summary.totalAlertsCount > 0
        ? `｜ <span style="color:#9a2f22;font-weight:700;">⚠️ ${itinerary.summary.totalAlertsCount} 則邏輯提醒</span>`
        : `｜ <span style="color:#2a5238;font-weight:700;">✓ 路線順暢</span>`
    }`;
  }

  // Step 0: Welcome (Blank vs 3 Templates)
  function renderStep0() {
    const templates = window.TRIP_CONFIG.templates;
    return `
      <div class="step-hero">
        <div class="step-kicker">TAICHUNG FAMILY JOURNAL · 2027.01.27 – 01.30</div>
        <h2 class="step-heading serif">用舒服的節奏，一步步拼出你們家的台中四天三夜</h2>
        <p class="step-lead">
          不用一次面對滿滿的景點與地圖。跟著時間軸從<strong>臺東出發班次</strong>開始，每天先挑一個生活圈減少搭車，
          系統會即時幫你們把關時間、跨區距離與高鐵銜接。
        </p>
      </div>

      <div class="start-grid">
        <div class="blank-card">
          <div>
            <span class="tag-pill">自由揮灑</span>
            <h2 class="serif">從空白版面開始自己挑</h2>
            <p style="font-size:0.9rem;color:#57534e;margin:0;">
              想要一家三口從零開始邊聊天邊挑選嗎？四天行程將保持乾淨空白，每一天都會先讓你們選區域，再挑喜歡的景點與美食。
            </p>
          </div>
          <div>
            <button id="btnStartBlank" class="btn btn-primary" style="width:100%;justify-content:center;padding:12px 18px;font-size:0.95rem;">
              📝 開啟空白旅帳，一步步規劃 →
            </button>
          </div>
        </div>

        <div>
          <div style="font-size:0.84rem;font-weight:700;color:#78716c;margin-bottom:10px;">
            或者，先套用一套精選範本當底稿（套用後每一天都能自由增減或清空）：
          </div>
          <div class="template-stack">
            ${templates
              .map(
                (t) => `
              <div class="template-card">
                <div>
                  <span class="tag-pill warm">${t.badge}</span>
                  <div class="serif" style="font-size:1.12rem;font-weight:700;margin-bottom:4px;">${t.title}</div>
                  <div style="font-size:0.84rem;color:#78716c;">${t.subtitle}</div>
                </div>
                <button class="btn btn-accent" data-apply-tpl="${t.id}" style="flex-shrink:0;">套用並微調 →</button>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  }

  // Step 1: Outbound Train & Hotel
  function renderStep1() {
    const td = window.TRANSIT_DATA;
    const fares = getTransitFares();
    const outOpt = getOutbound();
    const hotel = getHotel();

    return `
      <div class="step-hero">
        <div class="step-kicker">STEP 1 · 出發與落腳處</div>
        <h2 class="step-heading serif">先決定 1/27 從臺東幾點出發，以及三晚想住哪一區</h2>
        <p class="step-lead">
          這兩個決定會成為後續四天行程的時間與路線起點。臺鐵南迴線直達<strong>新左營站</strong>（與高鐵左營站共構），站內預留 25–35 分鐘帶小朋友轉車最從容。
        </p>
      </div>

      <section class="section-card">
        <div class="section-card-head">
          <h2 class="serif">🚆 1/27（週三）去程：臺東 ➔ 新左營 ➔ 高鐵臺中</h2>
          <span style="font-size:0.82rem;color:#78716c;">2 大 1 小雙鐵來回估算約 <strong style="color:#3d5a47;">$${fares.total.toLocaleString()}</strong></span>
        </div>
        <div class="option-grid-2">
          ${td.outboundOptions
            .map(
              (o) => `
            <div class="choice-card ${o.id === outOpt.id ? "selected" : ""}" data-select-out="${o.id}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span class="tag-pill ${o.recommended ? "warm" : ""}" style="margin:0;">${o.badge}</span>
                <span style="font-size:0.76rem;color:#78716c;">${o.totalText}</span>
              </div>
              <div class="choice-title serif">${o.title}</div>
              <div class="choice-legs">
                <div>🚆 <strong>${o.traTrain}</strong>：${o.traDepart} 臺東 ➔ ${o.traArrive} 新左營</div>
                <span class="buffer-chip">🚶 新左營站內轉乘緩衝 ${o.transferMins} 分鐘</span>
                <div>🚄 <strong>${o.hsrTrain}</strong>：${o.hsrDepart} 左營 ➔ ${o.hsrArrive} 臺中</div>
              </div>
              <div style="font-size:0.8rem;color:#57534e;">💡 ${o.tip}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </section>

      <section class="section-card">
        <div class="section-card-head">
          <h2 class="serif">🏨 選擇這三晚的預設住宿生活圈</h2>
          <span style="font-size:0.82rem;color:#78716c;">尚未訂房也沒關係，隨時可回來切換比較順路度</span>
        </div>
        <div class="option-grid-2">
          ${window.TRIP_CONFIG.hotelOptions
            .map(
              (h) => `
            <div class="choice-card ${h.id === hotel.id ? "selected" : ""}" data-select-hotel="${h.id}">
              <div class="choice-title serif">${h.name}</div>
              <div style="font-size:0.83rem;color:#44403c;">${h.pros}</div>
              <div style="font-size:0.78rem;color:#3d5a47;font-weight:700;">🚕 往返高鐵臺中站：${h.avgTaxiToHsr}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </section>
    `;
  }

  // Steps 2–5: Single Day Guided Picker
  function renderDayStep(dayNum, itinerary) {
    const dayObj = itinerary.days.find((d) => d.day === dayNum);
    const activeZone = ui.activeZoneByDay[dayNum] || "all";
    const zoneMeta = window.TRIP_CONFIG.zones.find((z) => z.id === activeZone);
    const outOpt = getOutbound();
    const inOpt = getInbound();

    // Filter spots by zone + rainOnly + search
    const filteredSpots = allSpots().filter((s) => {
      if (state.rainOnly && !s.isIndoor) return false;
      if (activeZone !== "all" && window.TripPlanner.getZoneBucket(s) !== activeZone) return false;
      if (ui.searchQuery) {
        const hay = `${s.name} ${s.subtitle} ${s.area} ${s.description} ${s.reviewHighlight}`.toLowerCase();
        if (!hay.includes(ui.searchQuery)) return false;
      }
      return true;
    });

    const ratio = Math.min(100, Math.round((dayObj.dayPlayHours / dayObj.availableHours) * 100));
    const meterColor =
      dayObj.alerts.some((a) => a.severity === "error")
        ? "#c0392b"
        : dayObj.dayPlayHours > dayObj.availableHours + 0.6
        ? "#d97706"
        : "#3d5a47";

    const returnSelectorHtml =
      dayNum === 4
        ? `
      <section class="section-card" style="padding:18px 20px;margin-bottom:20px;">
        <div class="section-card-head" style="margin-bottom:12px;">
          <h2 class="serif">🚆 先挑 1/30（週六）回程班次：高鐵臺中 ➔ 左營 ➔ 臺東</h2>
          <span style="font-size:0.8rem;color:#78716c;">選定後會立即算出今天離開台中前還有多少安全遊玩時間</span>
        </div>
        <div class="option-grid-3">
          ${window.TRANSIT_DATA.inboundOptions
            .map(
              (o) => `
            <div class="choice-card ${o.id === inOpt.id ? "selected" : ""}" data-select-in="${o.id}" style="padding:13px 14px;">
              <span class="tag-pill ${o.recommended ? "warm" : ""}" style="margin:0;width:fit-content;">${o.badge}</span>
              <div class="choice-title serif" style="font-size:0.95rem;">${o.title}</div>
              <div style="font-size:0.78rem;color:#44403c;">
                🚄 ${o.hsrDepart} 臺中開 ➔ 緩衝 ${o.transferMins} 分 ➔ 🚆 ${o.traTrain.split("（")[0]} ${o.traArrive} 回臺東
              </div>
            </div>
          `
            )
            .join("")}
        </div>
      </section>
    `
        : "";

    const daySubtitle =
      dayNum === 1
        ? `預計 ${outOpt.hsrArrive} 抵達高鐵臺中站，扣除放行李與移動，建議輕鬆排約 ${dayObj.availableHours} 小時。`
        : dayNum === 4
        ? `預計 ${inOpt.hsrDepart} 搭高鐵返程（${inOpt.traArrive} 回到臺東），上午至下午建議排約 ${dayObj.availableHours} 小時以內。`
        : `全日自由探索！建議集中在 1–2 個相鄰生活圈，總遊玩時長約 6–8 小時最舒服。`;

    return `
      <div class="step-hero">
        <div class="step-kicker">STEP ${dayNum + 1} · ${dayObj.label}</div>
        <h2 class="step-heading serif">挑選 ${dayObj.label} 想去的景點</h2>
        <p class="step-lead">${daySubtitle}</p>
      </div>

      ${returnSelectorHtml}

      <div class="day-split">
        <!-- Left: Zone-first Spot Picker -->
        <div>
          <div class="zone-box">
            <div class="zone-box-top">
              <strong style="font-size:0.9rem;">📍 第一步：先選生活圈（同區景點放同一天最省車程）</strong>
              <span style="font-size:0.78rem;color:#78716c;">顯示 ${filteredSpots.length} 處</span>
            </div>
            <div class="zone-pills">
              ${window.TRIP_CONFIG.zones
                .map(
                  (z) => `
                <button class="zone-pill ${activeZone === z.id ? "active" : ""}" data-zone="${z.id}">
                  ${z.icon} ${z.name}
                </button>
              `
                )
                .join("")}
              <button class="zone-pill ${activeZone === "all" ? "active" : ""}" data-zone="all">🗺️ 看全部區域</button>
            </div>
            <div class="zone-desc">
              ${
                zoneMeta
                  ? `<strong>${zoneMeta.icon} ${zoneMeta.name}：</strong>${zoneMeta.tagline}（💡 ${zoneMeta.rideTip}）`
                  : "目前顯示台中全部區域景點；建議優先把同一生活圈的景點排在同一天以減少搭車時間。"
              }
            </div>
          </div>

          <div class="filter-inline">
            <input id="daySearchInput" class="search-box" type="search" value="${ui.searchQuery}" placeholder="在目前列表搜尋景點名稱、美食、綠美圖..." />
          </div>

          <div class="spots-grid">
            ${
              filteredSpots.length === 0
                ? `<div class="section-card" style="grid-column:1/-1;text-align:center;color:#78716c;">此條件下沒有景點，試著切換其他生活圈或關閉雨天篩選。</div>`
                : filteredSpots
                    .map((s) => {
                      const assigned = getAssignedDay(s.id);
                      const inThisDay = assigned === dayNum;
                      const inOtherDay = assigned && assigned !== dayNum;
                      const w = state.wishes[s.id] || [];
                      return `
                        <article class="mag-card ${inThisDay ? "in-this-day" : ""} ${inOtherDay ? "in-other-day" : ""}">
                          <div class="mag-photo" data-detail="${s.id}">
                            <img src="${s.photo}" alt="${s.name}" loading="lazy" />
                            <div class="photo-top-row">
                              <span class="rating-chip">★ ${s.rating} (${s.reviewCount})</span>
                              ${s.isIndoor ? `<span class="indoor-chip">☔ 室內雨備</span>` : ""}
                            </div>
                            ${
                              assigned
                                ? `<span class="assigned-ribbon" style="background:${DAY_COLORS[assigned]};">${inThisDay ? "✓ 已選入今天" : `已排在 Day ${assigned}`}</span>`
                                : ""
                            }
                          </div>
                          <div class="mag-body">
                            <h3 class="mag-title serif">${s.name}</h3>
                            <div class="mag-sub">${s.subtitle}</div>
                            <div class="mag-meta">
                              <span class="meta-chip">📍 ${s.area}</span>
                              <span class="meta-chip">⏱️ ${s.durationHours}h</span>
                              <span class="meta-chip">🎫 ${s.ticketAdult === 0 ? "免費" : "$" + s.ticketAdult + "/人"}</span>
                            </div>
                            <div class="mag-quote">${s.reviewHighlight}</div>
                            <div class="mag-footer">
                              ${
                                inThisDay
                                  ? `<button class="btn btn-sm btn-soft" data-remove-day="${s.id}">✕ 從本日移除</button>`
                                  : inOtherDay
                                  ? `<button class="btn btn-sm" data-add-day="${s.id}">⇄ 改移到今天</button>`
                                  : `<button class="btn btn-sm btn-primary" data-add-day="${s.id}">＋ 加入 Day ${dayNum}</button>`
                              }
                              <div class="wish-row" title="標記家人想去的願望">
                                <button class="wish-btn ${w.includes("dad") ? "active" : ""}" data-wish="${s.id}" data-member="dad">👨</button>
                                <button class="wish-btn ${w.includes("mom") ? "active" : ""}" data-wish="${s.id}" data-member="mom">👩</button>
                                <button class="wish-btn ${w.includes("son") ? "active" : ""}" data-wish="${s.id}" data-member="son">👦</button>
                              </div>
                            </div>
                            <div class="mag-links">
                              <button class="link-btn" data-detail="${s.id}">📖 開放時間與詳情</button>
                              <a class="link-btn" href="${s.googleMapsUrl}" target="_blank" rel="noopener">🗺️ Google 評論↗</a>
                            </div>
                          </div>
                        </article>
                      `;
                    })
                    .join("")
            }
          </div>
        </div>

        <!-- Right Sticky: Today's Alerts + Map + Timeline -->
        <aside class="day-sidebar">
          <div class="side-card">
            <div class="side-head">
              <h3 class="serif" style="color:${DAY_COLORS[dayNum]};">${dayObj.label} 順遊看板</h3>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-sm btn-soft" id="btnOptThisDay" title="自動排本日最順路線">✨ 排最順</button>
                <button class="btn btn-sm" id="btnClearThisDay" title="清空今天重新挑選">清空</button>
              </div>
            </div>

            <div class="pace-meter">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span>今日已排 <strong>${dayObj.dayPlayHours}h</strong> / 建議上限 ${dayObj.availableHours}h</span>
                <span style="font-weight:700;color:${meterColor};">${dayObj.pace.label}</span>
              </div>
              <div class="meter-bar">
                <div class="meter-fill" style="width:${ratio}%;background:${meterColor};"></div>
              </div>
            </div>

            <!-- Smart Logic Alerts -->
            <div class="alerts-wrap">
              ${
                dayObj.alerts.length === 0
                  ? `<div class="alert-box ok">
                       <div class="alert-title">✓ 邏輯檢查通過</div>
                       <div>${dayObj.tips[0] || "時間、休館日與路線距離皆合理。"}</div>
                     </div>`
                  : dayObj.alerts
                      .map(
                        (a, i) => `
                      <div class="alert-box ${a.severity}">
                        <div class="alert-title">${a.severity === "error" ? "🚨" : "⚠️"} ${a.title}</div>
                        <div>${a.detail}</div>
                        ${
                          a.fixAction
                            ? `<div class="alert-fix-row">
                                 <button class="btn btn-sm btn-accent" data-fix-idx="${i}">✨ ${a.fixAction.label}</button>
                               </div>`
                            : ""
                        }
                      </div>
                    `
                      )
                      .join("")
              }
            </div>

            <!-- Dedicated Day Map -->
            <div id="dayMap" class="day-map-box"></div>

            <!-- Today's Timeline -->
            <div class="timeline-body">
              ${
                dayObj.items.length === 0
                  ? `<div style="text-align:center;color:#78716c;font-size:0.84rem;padding:14px 4px;">
                       本日還是空白頁 🌿<br/>從左側挑 2–3 個同區景點，地圖與時間軸會立即自動繪製！
                     </div>`
                  : `
                    <div class="anchor-line">${dayNum === 1 ? `🚄 高鐵臺中站抵達（${outOpt.hsrArrive}）` : `🏨 ${dayObj.startPoint.shortName} 出發（09:30）`}</div>
                    ${dayObj.items
                      .map(
                        (item, idx) => `
                      <div class="leg-line">${item.legFromPrev.icon} ${item.legFromPrev.transitText}</div>
                      <div class="tl-item">
                        <div class="tl-top">
                          <span class="tl-time">${item.startClock}–${item.endClock}</span>
                          <span class="tl-name">${idx + 1}. ${item.spot.name}</span>
                        </div>
                        <div class="tl-actions">
                          <button class="mini-btn" data-tl-up="${idx}" ${idx === 0 ? "disabled" : ""}>↑ 上移</button>
                          <button class="mini-btn" data-tl-down="${idx}" ${idx === dayObj.items.length - 1 ? "disabled" : ""}>↓ 下移</button>
                          <button class="mini-btn danger" data-remove-day="${item.spot.id}">✕ 移除</button>
                        </div>
                      </div>
                    `
                      )
                      .join("")}
                    ${dayObj.legToEnd ? `<div class="leg-line">${dayObj.legToEnd.icon} ${dayObj.legToEnd.transitText}</div>` : ""}
                    <div class="anchor-line">${dayNum === 4 ? `🚄 高鐵臺中站搭車（${inOpt.hsrDepart} ➔ ${inOpt.traArrive} 回到臺東）` : `🏨 返回 ${dayObj.endPoint.shortName}`}</div>
                  `
              }
            </div>
          </div>
        </aside>
      </div>
    `;
  }

  // Step 6: Complete Overview & Export
  function renderStep6(itinerary) {
    const outOpt = getOutbound();
    const inOpt = getInbound();
    const fares = getTransitFares();
    const td = window.TRANSIT_DATA;

    const allAlerts = [];
    itinerary.days.forEach((d) => {
      d.alerts.forEach((a) => allAlerts.push({ day: d.day, label: d.label, ...a }));
    });

    return `
      <div class="step-hero">
        <div class="step-kicker">STEP 6 · COMPLETE JOURNAL</div>
        <h2 class="step-heading serif">2027 台中四天三夜家庭旅帳總覽</h2>
        <p class="step-lead">
          去程 <strong>${outOpt.traDepart} 臺東出發（${outOpt.traTrain.split("（")[0]}）➔ ${outOpt.hsrArrive} 到台中</strong> ｜
          回程 <strong>${inOpt.hsrDepart} 台中搭高鐵 ➔ ${inOpt.traArrive} 回到臺東（${inOpt.traTrain.split("（")[0]}）</strong> ｜
          住宿參考：<strong>${getHotel().name}</strong>
        </p>
      </div>

      ${
        allAlerts.length > 0
          ? `<div class="section-card no-print" style="border-color:#e5b2ab;background:#fdf0ee;padding:16px 20px;">
               <div style="font-weight:800;color:#9a2f22;margin-bottom:6px;">⚠️ 行程總檢發現 ${allAlerts.length} 則提醒，建議調整後出發更順暢：</div>
               <ul style="margin:0;padding-left:20px;font-size:0.84rem;color:#9a2f22;">
                 ${allAlerts
                   .map(
                     (a) =>
                       `<li style="margin-bottom:4px;"><strong>Day ${a.day}：</strong>${a.title} — <button class="link-btn" style="color:#9a2f22;text-decoration:underline;" data-jump-day="${a.day}">前往 Day ${a.day} 調整 →</button></li>`
                   )
                   .join("")}
               </ul>
             </div>`
          : `<div class="section-card no-print" style="border-color:#b8d3c1;background:#eef5f0;padding:14px 20px;color:#2a5238;font-weight:700;">
               ✓ 四天行程邏輯總檢全部通過！時間銜接、高鐵緩衝與地理順路度都很理想。
             </div>`
      }

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-val">${itinerary.summary.totalSpots} 站</div>
          <div class="kpi-lbl">四天精選景點與美食</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val">$${fares.total.toLocaleString()}</div>
          <div class="kpi-lbl">雙鐵來回估算（2大1小）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val">$${itinerary.summary.totalTicketFamily.toLocaleString()}</div>
          <div class="kpi-lbl">景點門票估算（2大1小）</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val">約 $${itinerary.summary.totalTaxiEst.toLocaleString()}</div>
          <div class="kpi-lbl">市區計程車車資上限（${itinerary.summary.totalRoadKm} km）</div>
        </div>
      </div>

      <section class="section-card no-print" style="padding:16px 20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <h3 class="serif" style="margin:0;">🗺️ 四天全覽順遊地圖</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm ${ui.overviewDayFilter === "all" ? "btn-primary" : ""}" data-ov-day="all">全部四天</button>
            ${[1, 2, 3, 4]
              .map(
                (n) =>
                  `<button class="btn btn-sm ${ui.overviewDayFilter === n ? "btn-primary" : ""}" data-ov-day="${n}">Day ${n}</button>`
              )
              .join("")}
          </div>
        </div>
        <div id="overviewMap" class="overview-map-box" style="border-radius:14px;overflow:hidden;border:1px solid #e6dfd3;"></div>
      </section>

      <div class="overview-days-grid">
        ${itinerary.days
          .map(
            (d) => `
          <div class="side-card">
            <div class="side-head" style="background:${DAY_COLORS[d.day]};color:#faf7f2;">
              <h3 class="serif">${d.label}</h3>
              <button class="btn btn-sm no-print" style="background:rgba(255,255,255,0.2);color:#fff;border-color:rgba(255,255,255,0.35);" data-jump-day="${d.day}">✏️ 修改這天</button>
            </div>
            <div style="padding:8px 16px;background:#faf7f2;border-bottom:1px solid #e6dfd3;font-size:0.78rem;color:#57534e;display:flex;gap:12px;flex-wrap:wrap;">
              <span>📍 ${d.items.length} 站</span>
              <span>⏱️ 遊玩 ${d.dayPlayHours}h</span>
              <span>🛣️ ${d.dayRoadKm} km</span>
              <span>🚕 約 $${d.dayTaxiEst}</span>
            </div>
            <div class="timeline-body" style="max-height:none;">
              ${
                d.items.length === 0
                  ? `<div style="color:#78716c;font-size:0.84rem;padding:10px 0;">（這天尚未安排景點）</div>`
                  : `
                    <div class="anchor-line">${d.day === 1 ? `🚄 ${outOpt.hsrArrive} 抵達高鐵臺中站（${outOpt.traDepart} 臺東出發）` : `🏨 ${d.startPoint.shortName} 出發（09:30）`}</div>
                    ${d.items
                      .map(
                        (item, idx) => `
                      <div class="leg-line">${item.legFromPrev.icon} ${item.legFromPrev.transitText}</div>
                      <div class="tl-item">
                        <div class="tl-top">
                          <span class="tl-time">${item.startClock}–${item.endClock}</span>
                          <span class="tl-name">${idx + 1}. ${item.spot.name}</span>
                        </div>
                        <div style="font-size:0.76rem;color:#78716c;margin-top:3px;">📍 ${item.spot.area} ｜ 🎫 ${item.ticketSum === 0 ? "免費" : `一家三口 $${item.ticketSum}`}</div>
                      </div>
                    `
                      )
                      .join("")}
                    ${d.legToEnd ? `<div class="leg-line">${d.legToEnd.icon} ${d.legToEnd.transitText}</div>` : ""}
                    <div class="anchor-line">${d.day === 4 ? `🚄 ${inOpt.hsrDepart} 高鐵臺中發車 ➔ ${inOpt.traArrive} 回到臺東` : `🏨 返回 ${d.endPoint.shortName}`}</div>
                  `
              }
            </div>
          </div>
        `
          )
          .join("")}
      </div>

      <section class="section-card no-print" style="margin-top:20px;">
        <div class="section-card-head">
          <h3 class="serif" style="margin:0;">⏰ 雙鐵開賣搶票提醒與官網查票</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="btn btn-sm" href="${td.links.tra}" target="_blank" rel="noopener">🚆 台鐵官網查票↗</a>
            <a class="btn btn-sm" href="${td.links.hsr}" target="_blank" rel="noopener">🚄 高鐵官網查票↗</a>
          </div>
        </div>
        <div style="font-size:0.84rem;color:#44403c;display:grid;gap:6px;">
          ${td.bookingAlerts.map((a) => `<div>• <strong>${a.label}：</strong>${a.text}</div>`).join("")}
          <div style="color:#78716c;font-size:0.8rem;margin-top:4px;">💡 註：新自強 EMU3000 不發售無座票且不可刷悠遊卡，請務必於開賣當日提前劃位。</div>
        </div>
      </section>
    `;
  }

  // Map Rendering (NLSC Taiwan EMAP default + Carto + Esri switcher)
  function destroyMap() {
    if (activeMap) {
      activeMap.remove();
      activeMap = null;
    }
  }

  async function fetchRoad(points) {
    if (points.length < 2) return null;
    const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join("|");
    if (routeCache.has(key)) return routeCache.get(key);
    const coords = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3200);
      const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`, {
        signal: ctrl.signal
      });
      clearTimeout(t);
      if (!res.ok) return null;
      const data = await res.json();
      if (data.routes && data.routes[0] && data.routes[0].geometry) {
        const latlngs = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        routeCache.set(key, latlngs);
        return latlngs;
      }
    } catch (e) {}
    return null;
  }

  async function mountMap(containerId, daysToDraw) {
    destroyMap();
    const el = document.getElementById(containerId);
    if (!el) return;

    const mySeq = ++routeSeq;
    activeMap = L.map(containerId, { zoomControl: true }).setView([24.160, 120.660], 12);

    const nlsc = L.tileLayer(
      "https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}",
      { maxZoom: 19, attribution: "&copy; 內政部國土測繪中心" }
    );
    const carto = L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
      { maxZoom: 19, subdomains: "abcd", attribution: "&copy; OpenStreetMap &copy; CARTO" }
    );
    const esri = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, attribution: "&copy; Esri" }
    );
    nlsc.addTo(activeMap);
    L.control.layers({ "🇹🇼 臺灣地圖": nlsc, "🗺️ 清爽地圖": carto, "🛰️ 衛星影像": esri }, null, { position: "topright" }).addTo(activeMap);

    const hotel = getHotel();
    const hsr = window.TRIP_CONFIG.hsrStation;
    const boundsPts = [hotel];

    // Show HSR marker if Day 1 or Day 4 or overview
    const needHsr = daysToDraw.some((d) => d.day === 1 || d.day === 4);
    if (needHsr) {
      boundsPts.push(hsr);
      L.marker([hsr.lat, hsr.lng], {
        icon: L.divIcon({
          className: "",
          html: `<div class="anchor-marker" style="background:#9a2f22;">🚄 高鐵台中站</div>`,
          iconSize: [104, 24],
          iconAnchor: [52, 12]
        }),
        zIndexOffset: 500
      }).addTo(activeMap);
    }

    L.marker([hotel.lat, hotel.lng], {
      icon: L.divIcon({
        className: "",
        html: `<div class="anchor-marker">🏨 ${hotel.shortName}</div>`,
        iconSize: [110, 24],
        iconAnchor: [55, 12]
      }),
      zIndexOffset: 500
    }).addTo(activeMap);

    daysToDraw.forEach((d) => {
      const color = DAY_COLORS[d.day];
      d.items.forEach((item) => {
        boundsPts.push(item.spot);
        L.marker([item.spot.lat, item.spot.lng], {
          icon: L.divIcon({
            className: "",
            html: `<div class="custom-marker" style="width:28px;height:28px;background:${color};">${daysToDraw.length > 1 ? `${d.day}-${item.order}` : item.order}</div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14]
          }),
          zIndexOffset: 300
        })
          .bindPopup(`<strong>${d.label} 第 ${item.order} 站｜${item.spot.name}</strong><br/><small>⏰ ${item.startClock}–${item.endClock}</small>`)
          .addTo(activeMap);
      });
    });

    if (boundsPts.length >= 2) {
      activeMap.fitBounds(L.latLngBounds(boundsPts.map((p) => [p.lat, p.lng])).pad(0.22));
    } else {
      activeMap.setView([hotel.lat, hotel.lng], 13);
    }

    for (const d of daysToDraw) {
      if (d.items.length === 0) continue;
      const wps = [d.startPoint, ...d.items.map((i) => i.spot), d.endPoint];
      const road = await fetchRoad(wps);
      if (mySeq !== routeSeq || !activeMap) return;
      L.polyline(road || wps.map((p) => [p.lat, p.lng]), {
        color: DAY_COLORS[d.day],
        weight: 4,
        opacity: 0.86,
        dashArray: road ? null : "6 6"
      }).addTo(activeMap);
    }
  }

  // Modal: Spot Detail
  function openSpotDetail(spotId) {
    const s = spotById(spotId);
    if (!s) return;
    document.getElementById("detailTitle").textContent = s.name;
    document.getElementById("detailBody").innerHTML = `
      <img class="detail-photo" src="${s.photo}" alt="${s.name}" />
      <div class="mag-meta" style="margin-bottom:10px;">
        <span class="meta-chip">★ Google ${s.rating}（${s.reviewCount} 則評論）</span>
        <span class="meta-chip">📍 ${s.area}</span>
        <span class="meta-chip">⏱️ 建議 ${s.durationHours} 小時</span>
        <span class="meta-chip">${s.isIndoor ? "☔ 室內雨天備案" : "☀️ 戶外景點"}</span>
      </div>
      <p style="font-size:0.9rem;margin:0 0 10px;">${s.description}</p>
      <div class="mag-quote"><strong>Google 評論精華：</strong>${s.reviewHighlight}</div>
      <div style="font-size:0.84rem;display:grid;gap:6px;background:#faf7f2;padding:11px 13px;border-radius:12px;border:1px solid #e6dfd3;margin-bottom:14px;">
        <div><strong>🕒 開放時間：</strong>${s.openHoursText}</div>
        <div><strong>📅 休館提醒：</strong>${s.holidayNote}</div>
        <div><strong>🎫 門票花費：</strong>${s.ticketNote}</div>
        <div><strong>🚌 交通方式：</strong>${s.transportTip}</div>
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <a class="btn btn-primary" href="${s.googleMapsUrl}" target="_blank" rel="noopener">🗺️ 在 Google 地圖看更多評論與實景↗</a>
      </div>
    `;
    document.getElementById("detailModal").classList.add("open");
  }

  // Export LINE Text
  function buildLineText(itinerary) {
    const outOpt = getOutbound();
    const inOpt = getInbound();
    const fares = getTransitFares();
    const lines = [
      `🌿 臺中旅帳 2027｜四天三夜家庭旅行（1/27 三 ～ 1/30 六）`,
      `🏨 住宿生活圈：${getHotel().name}`,
      `🚆 去程 1/27：${outOpt.traDepart} 臺東（${outOpt.traTrain}）➔ ${outOpt.traArrive} 新左營轉高鐵（緩衝${outOpt.transferMins}分）➔ ${outOpt.hsrArrive} 到台中`,
      `🚆 回程 1/30：${inOpt.hsrDepart} 台中搭高鐵 ➔ ${inOpt.hsrArrive} 左營轉台鐵（緩衝${inOpt.transferMins}分，${inOpt.traTrain}）➔ ${inOpt.traArrive} 回台東`,
      `💰 雙鐵來回（2大1小）：$${fares.total.toLocaleString()}｜門票：$${itinerary.summary.totalTicketFamily}｜市區車資上限：$${itinerary.summary.totalTaxiEst}`,
      ``
    ];
    itinerary.days.forEach((d) => {
      lines.push(`【${d.label}】(${d.items.length}站・約 ${d.dayRoadKm} km)`);
      if (d.items.length === 0) lines.push(`  （尚未安排）`);
      else d.items.forEach((i, idx) => lines.push(`  ${idx + 1}. ${i.startClock}-${i.endClock} ${i.spot.name}（${i.spot.area}）`));
      lines.push(``);
    });
    return lines.join("\n");
  }

  function copyText(text, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(msg)).catch(() => fallbackCopy(text, msg));
    } else fallbackCopy(text, msg);
  }

  function fallbackCopy(text, msg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    showToast(msg);
  }

  // Master Render
  function render() {
    const itinerary = computeItinerary();
    renderChrome(itinerary);

    const stage = document.getElementById("stage");
    const stepMeta = STEPS.find((s) => s.id === state.step);

    if (state.step === 0) {
      destroyMap();
      stage.innerHTML = renderStep0();
      document.getElementById("btnStartBlank").addEventListener("click", applyBlankStart);
      stage.querySelectorAll("[data-apply-tpl]").forEach((btn) => {
        btn.addEventListener("click", () => applyTemplate(btn.dataset.applyTpl));
      });
      return;
    }

    if (state.step === 1) {
      destroyMap();
      stage.innerHTML = renderStep1();
      stage.querySelectorAll("[data-select-out]").forEach((card) => {
        card.addEventListener("click", () => {
          state.outboundId = card.dataset.selectOut;
          saveState();
          render();
          showToast(`🚆 已選擇去程：${getOutbound().title}`);
        });
      });
      stage.querySelectorAll("[data-select-hotel]").forEach((card) => {
        card.addEventListener("click", () => {
          state.hotelId = card.dataset.selectHotel;
          saveState();
          render();
          showToast(`🏨 已選擇住宿區：${getHotel().shortName}`);
        });
      });
      return;
    }

    if (stepMeta && stepMeta.day) {
      const dayNum = stepMeta.day;
      const dayObj = itinerary.days.find((d) => d.day === dayNum);
      stage.innerHTML = renderDayStep(dayNum, itinerary);

      // Bind day events
      stage.querySelectorAll("[data-select-in]").forEach((card) => {
        card.addEventListener("click", () => {
          state.inboundId = card.dataset.selectIn;
          saveState();
          render();
          showToast(`🚆 已選擇回程：${getInbound().title}`);
        });
      });

      stage.querySelectorAll("[data-zone]").forEach((btn) => {
        btn.addEventListener("click", () => {
          ui.activeZoneByDay[dayNum] = btn.dataset.zone;
          render();
        });
      });

      const searchEl = document.getElementById("daySearchInput");
      if (searchEl) {
        searchEl.addEventListener("input", (e) => {
          ui.searchQuery = e.target.value.trim().toLowerCase();
          render();
          const newInput = document.getElementById("daySearchInput");
          if (newInput) {
            newInput.focus();
            newInput.setSelectionRange(newInput.value.length, newInput.value.length);
          }
        });
      }

      stage.querySelectorAll("[data-add-day]").forEach((btn) => {
        btn.addEventListener("click", () => addSpotToDay(btn.dataset.addDay, dayNum));
      });
      stage.querySelectorAll("[data-remove-day]").forEach((btn) => {
        btn.addEventListener("click", () => removeSpotFromDay(btn.dataset.removeDay, dayNum));
      });
      stage.querySelectorAll("[data-wish]").forEach((btn) => {
        btn.addEventListener("click", () => toggleWish(btn.dataset.wish, btn.dataset.member));
      });
      stage.querySelectorAll("[data-detail]").forEach((el) => {
        el.addEventListener("click", () => openSpotDetail(el.dataset.detail));
      });
      stage.querySelectorAll("[data-tl-up]").forEach((btn) => {
        btn.addEventListener("click", () => reorderInDay(dayNum, Number(btn.dataset.tlUp), -1));
      });
      stage.querySelectorAll("[data-tl-down]").forEach((btn) => {
        btn.addEventListener("click", () => reorderInDay(dayNum, Number(btn.dataset.tlDown), 1));
      });
      stage.querySelectorAll("[data-fix-idx]").forEach((btn) => {
        const alertObj = dayObj.alerts[Number(btn.dataset.fixIdx)];
        btn.addEventListener("click", () => executeFixAction(alertObj?.fixAction));
      });

      document.getElementById("btnOptThisDay").addEventListener("click", () => optimizeSingleDay(dayNum, true));
      document.getElementById("btnClearThisDay").addEventListener("click", () => clearDay(dayNum));

      mountMap("dayMap", [dayObj]);
      return;
    }

    if (state.step === 6) {
      stage.innerHTML = renderStep6(itinerary);
      stage.querySelectorAll("[data-jump-day]").forEach((btn) => {
        btn.addEventListener("click", () => goToStep(Number(btn.dataset.jumpDay) + 1));
      });
      stage.querySelectorAll("[data-ov-day]").forEach((btn) => {
        btn.addEventListener("click", () => {
          ui.overviewDayFilter = btn.dataset.ovDay === "all" ? "all" : Number(btn.dataset.ovDay);
          render();
        });
      });
      const drawDays =
        ui.overviewDayFilter === "all"
          ? itinerary.days
          : itinerary.days.filter((d) => d.day === ui.overviewDayFilter);
      mountMap("overviewMap", drawDays);
    }
  }

  // Global Header & Modal Bindings
  function initGlobalBindings() {
    document.getElementById("brandHome").addEventListener("click", () => goToStep(0));
    document.getElementById("btnRainToggle").addEventListener("click", () => {
      state.rainOnly = !state.rainOnly;
      saveState();
      render();
      showToast(state.rainOnly ? "☔ 已篩選為只顯示室內雨天備案景點" : "☀️ 已恢復顯示全部室內外景點");
    });

    document.getElementById("btnShareLink").addEventListener("click", () => {
      const url = `${window.location.origin}${window.location.pathname}#state=${encodeState(state)}`;
      copyText(url, "🔗 已複製分享連結！傳給家人打開就能看到目前進度。");
    });

    document.getElementById("btnCopyLine").addEventListener("click", () => {
      copyText(buildLineText(computeItinerary()), "💬 已複製 LINE 行程文字！直接貼到家庭群組即可。");
    });

    // Modals
    document.getElementById("closeDetailModal").addEventListener("click", () => {
      document.getElementById("detailModal").classList.remove("open");
    });
    document.getElementById("detailModal").addEventListener("click", (e) => {
      if (e.target.id === "detailModal") document.getElementById("detailModal").classList.remove("open");
    });

    document.getElementById("btnAddSpot").addEventListener("click", () => {
      document.getElementById("addSpotModal").classList.add("open");
    });
    const closeAdd = () => document.getElementById("addSpotModal").classList.remove("open");
    document.getElementById("closeAddModal").addEventListener("click", closeAdd);
    document.getElementById("cancelAddModal").addEventListener("click", closeAdd);
    document.getElementById("addSpotModal").addEventListener("click", (e) => {
      if (e.target.id === "addSpotModal") closeAdd();
    });

    document.getElementById("addSpotForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("newName").value.trim();
      if (!name) return;
      const category = document.getElementById("newCategory").value;
      const [zone, area, latStr, lngStr] = document.getElementById("newAreaPreset").value.split("|");
      const jitter = () => (Math.random() - 0.5) * 0.007;
      const ticketAdult = Math.max(0, Number(document.getElementById("newTicketAdult").value) || 0);
      const isIndoor = document.getElementById("newIndoor").value === "true";

      const newSpot = {
        id: "custom-" + Date.now(),
        name,
        subtitle: "家人自訂口袋名單",
        category,
        extraCategories: isIndoor ? ["indoor"] : [],
        area,
        zone,
        isSuburb: zone.includes("suburb"),
        isIndoor,
        lat: Number(latStr) + jitter(),
        lng: Number(lngStr) + jitter(),
        rating: 4.8,
        reviewCount: "家人推薦",
        reviewHighlight: document.getElementById("newDesc").value.trim() || "家人一起討論加入的自訂地點！",
        description: document.getElementById("newDesc").value.trim() || "家人自訂景點。",
        durationHours: Number(document.getElementById("newDuration").value) || 1.5,
        bestTimeSlot: document.getElementById("newBestSlot").value,
        openDays: [0, 1, 2, 3, 4, 5, 6],
        openHoursText: "依現場／Google 地圖公告為主",
        holidayNote: "出發前建議於 Google 地圖確認最新營業時間",
        ticketAdult,
        ticketChild: Math.round(ticketAdult * 0.7),
        ticketNote: ticketAdult > 0 ? `成人約 $${ticketAdult}` : "免費／自由消費",
        transportTip: `位於${area}，建議搭公車或計程車前往。`,
        photo: "assets/photos/calligraphy-greenway.jpg",
        googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("台中 " + name)}`,
        tags: ["自訂景點"]
      };
      state.customSpots.push(newSpot);
      closeAdd();
      document.getElementById("addSpotForm").reset();

      const stepMeta = STEPS.find((s) => s.id === state.step);
      if (stepMeta && stepMeta.day) {
        ui.activeZoneByDay[stepMeta.day] = window.TripPlanner.getZoneBucket(newSpot);
        addSpotToDay(newSpot.id, stepMeta.day);
      } else {
        saveState();
        render();
        showToast(`✓ 已新增「${name}」，在各天挑選步驟即可加入行程！`);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadState();
    initGlobalBindings();
    render();
  });
})();

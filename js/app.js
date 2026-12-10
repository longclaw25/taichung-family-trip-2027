(function () {
  const STORAGE_KEY = "taichung_family_trip_2027_v1";

  // Application State
  let state = {
    hotelId: "caowudao",
    outboundId: "out-306",
    inboundId: "in-317",
    arriveTime: "12:15",
    departTime: "15:50",
    rainMode: false,
    dayBuckets: { 1: [], 2: [], 3: [], 4: [] }, // array of spot IDs
    wishes: {
      "green-museumbrary": ["dad", "mom"],
      "nmns": ["son"],
      "fengjia": ["dad", "mom", "son"]
    }, // spotId -> ['dad', 'mom', 'son']
    customSpots: []
  };

  let uiState = {
    search: "",
    category: "all",
    scope: "all",
    mapDayFilter: "all" // 'all' or 1..4
  };

  let map = null;
  let markersLayer = null;
  let routesLayer = null;
  const routeCache = new Map();
  let renderSeq = 0;

  // Helpers
  function allSpots() {
    return window.INITIAL_SPOTS.concat(state.customSpots || []);
  }

  function spotById(id) {
    return allSpots().find((s) => s.id === id);
  }

  function getSelectedIdSet() {
    const set = new Set();
    for (const d of [1, 2, 3, 4]) {
      (state.dayBuckets[d] || []).forEach((id) => set.add(id));
    }
    return set;
  }

  function getAssignedDay(spotId) {
    for (const d of [1, 2, 3, 4]) {
      if ((state.dayBuckets[d] || []).includes(spotId)) return d;
    }
    return null;
  }

  function getHotel() {
    return (
      window.TRIP_CONFIG.hotelOptions.find((h) => h.id === state.hotelId) ||
      window.TRIP_CONFIG.hotelOptions[0]
    );
  }

  function getSelectedOutbound() {
    return (
      window.TRANSIT_DATA.outboundOptions.find((o) => o.id === state.outboundId) ||
      window.TRANSIT_DATA.outboundOptions[1]
    );
  }

  function getSelectedInbound() {
    return (
      window.TRANSIT_DATA.inboundOptions.find((o) => o.id === state.inboundId) ||
      window.TRANSIT_DATA.inboundOptions[1]
    );
  }

  function getTransitFamilyFares() {
    const f = window.TRANSIT_DATA.fares;
    const traRound = (f.traAdult * 2 + f.traChild) * 2;
    const hsrRound = (f.hsrAdult * 2 + f.hsrChild) * 2;
    return { traRound, hsrRound, total: traRound + hsrRound };
  }

  function updateTransitSummaryPill() {
    const outOpt = getSelectedOutbound();
    const inOpt = getSelectedInbound();
    const pill = document.getElementById("transitSummaryPill");
    if (!pill) return;
    pill.innerHTML = `🚄 去 ${outOpt.traDepart} 台東→${outOpt.hsrArrive} 台中 ｜ 回 ${inOpt.hsrDepart} 台中→${inOpt.traArrive} 台東 ▾`;
  }

  function openTransitModal() {
    renderTransitModalContent();
    document.getElementById("transitModal").classList.add("open");
  }

  function closeTransitModal() {
    document.getElementById("transitModal").classList.remove("open");
  }

  function renderTransitModalContent() {
    const td = window.TRANSIT_DATA;
    const fares = getTransitFamilyFares();
    const outOpt = getSelectedOutbound();
    const inOpt = getSelectedInbound();

    const body = document.getElementById("transitModalBody");
    body.innerHTML = `
      <div class="transit-summary-box">
        <div>
          <div><strong>💰 2 大 1 小雙鐵來回總票價估算（標準／對號座）</strong></div>
          <div class="transit-fare-big">$${fares.total.toLocaleString()} <span style="font-size:0.78rem;font-weight:600;color:#475569;">（台鐵 $${fares.traRound.toLocaleString()} ＋ 高鐵 $${fares.hsrRound.toLocaleString()}）</span></div>
          <div style="color:#475569;margin-top:3px;">${td.fares.note}</div>
        </div>
        <div>
          <div><strong>⏰ 搶票開賣日提醒（2027/1/27 出發・1/30 回程）</strong></div>
          ${td.bookingAlerts.map((a) => `<div style="margin-top:3px;">• <strong>${a.label}：</strong>${a.text}</div>`).join("")}
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
            <a class="btn btn-outline btn-sm" href="${td.links.tra}" target="_blank" rel="noopener">🚆 台鐵官網查票↗</a>
            <a class="btn btn-outline btn-sm" href="${td.links.hsr}" target="_blank" rel="noopener">🚄 高鐵官網查票↗</a>
          </div>
        </div>
      </div>

      <div class="transit-columns">
        <div class="transit-col">
          <h4>➡️ 去程 1/27（週三）臺東 ➔ 新左營 ➔ 高鐵臺中</h4>
          ${td.outboundOptions
            .map(
              (o) => `
            <div class="transit-card ${o.id === outOpt.id ? "selected" : ""}" data-pick-out="${o.id}">
              <div class="transit-card-top">
                <span class="transit-badge ${o.recommended ? "rec" : ""}">${o.badge}</span>
                <span style="font-size:0.74rem;color:#64748b;font-weight:700;">${o.totalText}</span>
              </div>
              <div class="transit-title">${o.title}</div>
              <div class="transit-legs">
                <div>🚆 <strong>${o.traTrain}</strong>：${o.traDepart} 臺東 ➔ ${o.traArrive} 新左營</div>
                <span class="transit-transfer-chip">🚶 新左營站內轉高鐵緩衝 ${o.transferMins} 分鐘</span>
                <div>🚄 <strong>${o.hsrTrain}</strong>：${o.hsrDepart} 左營 ➔ ${o.hsrArrive} 臺中</div>
              </div>
              <div class="transit-tip">💡 ${o.tip}</div>
            </div>
          `
            )
            .join("")}
        </div>

        <div class="transit-col">
          <h4>⬅️ 回程 1/30（週六）高鐵臺中 ➔ 左營 ➔ 臺東</h4>
          ${td.inboundOptions
            .map(
              (o) => `
            <div class="transit-card ${o.id === inOpt.id ? "selected" : ""}" data-pick-in="${o.id}">
              <div class="transit-card-top">
                <span class="transit-badge ${o.recommended ? "rec" : ""}">${o.badge}</span>
                <span style="font-size:0.74rem;color:#64748b;font-weight:700;">${o.totalText}</span>
              </div>
              <div class="transit-title">${o.title}</div>
              <div class="transit-legs">
                <div>🚄 <strong>${o.hsrTrain}</strong>：${o.hsrDepart} 臺中 ➔ ${o.hsrArrive} 左營</div>
                <span class="transit-transfer-chip">🚶 左營站內轉台鐵緩衝 ${o.transferMins} 分鐘</span>
                <div>🚆 <strong>${o.traTrain}</strong>：${o.traDepart} 新左營 ➔ ${o.traArrive} 臺東</div>
              </div>
              <div class="transit-tip">💡 ${o.tip}</div>
            </div>
          `
            )
            .join("")}
          <div style="font-size:0.76rem;color:#64748b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:9px 11px;margin-top:8px;">
            ℹ️ <strong>貼心提醒：</strong>台鐵新自強 EMU3000 不發售站票且不可刷悠遊卡，請務必提早對號訂票；以上為最新常態參考時刻表，實際班次請於 2026/12 月底開賣時以官網公告為準。
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid #e6e0d4;">
        <button class="btn btn-outline" id="btnTransitCloseBottom">先關閉</button>
        <button class="btn btn-primary" id="btnTransitApply">✅ 套用班次並同步更新四天行程</button>
      </div>
    `;

    body.querySelectorAll("[data-pick-out]").forEach((card) => {
      card.addEventListener("click", () => {
        state.outboundId = card.dataset.pickOut;
        const picked = getSelectedOutbound();
        state.arriveTime = picked.hsrArrive;
        document.getElementById("arriveTime").value = state.arriveTime;
        updateTransitSummaryPill();
        renderTransitModalContent();
      });
    });

    body.querySelectorAll("[data-pick-in]").forEach((card) => {
      card.addEventListener("click", () => {
        state.inboundId = card.dataset.pickIn;
        const picked = getSelectedInbound();
        state.departTime = picked.hsrDepart;
        document.getElementById("departTime").value = state.departTime;
        updateTransitSummaryPill();
        renderTransitModalContent();
      });
    });

    document.getElementById("btnTransitCloseBottom").addEventListener("click", () => {
      saveState();
      renderAll();
      closeTransitModal();
    });

    document.getElementById("btnTransitApply").addEventListener("click", () => {
      saveState();
      closeTransitModal();
      runAutoOptimize(false);
      showToast(
        `🚄 已套用：去程 ${getSelectedOutbound().hsrArrive} 到台中、回程 ${getSelectedInbound().hsrDepart} 離台中，行程已同步重排！`
      );
    });
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // Persistence & URL Hash Share
  function encodeStateForUrl(obj) {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeStateFromUrl(str) {
    const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(base64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // ignore storage errors
    }
  }

  function initDefaultSelection() {
    const defaults = window.INITIAL_SPOTS.filter((s) => s.defaultSelected);
    const bucketsObj = window.TripPlanner.autoAssignDays(
      defaults,
      getHotel(),
      window.TRIP_CONFIG.hsrStation,
      state.arriveTime,
      state.departTime,
      state.wishes
    );
    state.dayBuckets = {
      1: bucketsObj[1].map((s) => s.id),
      2: bucketsObj[2].map((s) => s.id),
      3: bucketsObj[3].map((s) => s.id),
      4: bucketsObj[4].map((s) => s.id)
    };
  }

  function loadState() {
    // 1. Check URL hash first (shared link)
    const hash = window.location.hash || "";
    if (hash.startsWith("#state=")) {
      try {
        const parsed = decodeStateFromUrl(hash.slice(7));
        if (parsed && parsed.dayBuckets) {
          state = { ...state, ...parsed };
          saveState();
          showToast("✨ 已載入家人分享的行程狀態！");
          return;
        }
      } catch (e) {
        console.warn("Invalid shared state in URL", e);
      }
    }

    // 2. LocalStorage
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.dayBuckets) {
          state = { ...state, ...parsed };
          return;
        }
      }
    } catch (e) {
      // ignore
    }

    // 3. Default preset
    initDefaultSelection();
    saveState();
  }

  // Re-run full auto-optimization on currently selected spots
  function runAutoOptimize(showNotice = true) {
    const selectedIds = [...getSelectedIdSet()];
    const selectedSpots = selectedIds.map(spotById).filter(Boolean);
    const bucketsObj = window.TripPlanner.autoAssignDays(
      selectedSpots,
      getHotel(),
      window.TRIP_CONFIG.hsrStation,
      state.arriveTime,
      state.departTime,
      state.wishes
    );
    state.dayBuckets = {
      1: bucketsObj[1].map((s) => s.id),
      2: bucketsObj[2].map((s) => s.id),
      3: bucketsObj[3].map((s) => s.id),
      4: bucketsObj[4].map((s) => s.id)
    };
    saveState();
    renderAll();
    if (showNotice) showToast("✨ 已依地理分區、時段與住宿位置重排最順行程！");
  }

  // Toggle spot selection (auto-places into optimal day or removes)
  function toggleSpotSelection(spotId) {
    const currentDay = getAssignedDay(spotId);
    if (currentDay) {
      state.dayBuckets[currentDay] = state.dayBuckets[currentDay].filter((id) => id !== spotId);
      saveState();
      renderAll();
      showToast(`已移除「${spotById(spotId)?.name}」`);
    } else {
      // 加入後重新智慧排程，自動放到最順的那一天與順序
      const selectedIds = [...getSelectedIdSet(), spotId];
      const selectedSpots = selectedIds.map(spotById).filter(Boolean);
      const bucketsObj = window.TripPlanner.autoAssignDays(
        selectedSpots,
        getHotel(),
        window.TRIP_CONFIG.hsrStation,
        state.arriveTime,
        state.departTime,
        state.wishes
      );
      state.dayBuckets = {
        1: bucketsObj[1].map((s) => s.id),
        2: bucketsObj[2].map((s) => s.id),
        3: bucketsObj[3].map((s) => s.id),
        4: bucketsObj[4].map((s) => s.id)
      };
      const newDay = getAssignedDay(spotId);
      saveState();
      renderAll();
      showToast(`✅ 已加入「${spotById(spotId)?.name}」→ 自動排入 Day ${newDay}`);
    }
  }

  function toggleWish(spotId, member) {
    if (!state.wishes[spotId]) state.wishes[spotId] = [];
    const idx = state.wishes[spotId].indexOf(member);
    if (idx === -1) {
      state.wishes[spotId].push(member);
    } else {
      state.wishes[spotId].splice(idx, 1);
    }
    saveState();
    renderSpotsList();
    renderItinerary();
  }

  // Manual itinerary controls
  function moveSpotToDay(spotId, fromDay, toDay) {
    if (fromDay === toDay) return;
    state.dayBuckets[fromDay] = state.dayBuckets[fromDay].filter((id) => id !== spotId);
    state.dayBuckets[toDay].push(spotId);
    // 重新幫目標天排最順順序
    const hotel = getHotel();
    const hsr = window.TRIP_CONFIG.hsrStation;
    const spotsObj = state.dayBuckets[toDay].map(spotById).filter(Boolean);
    const ordered = window.TripPlanner.optimizeDayOrder(
      spotsObj,
      toDay === 1 ? hsr : hotel,
      toDay === 4 ? hsr : hotel
    );
    state.dayBuckets[toDay] = ordered.map((s) => s.id);
    saveState();
    renderAll();
    showToast(`已移至 Day ${toDay} 並更新當日最順路徑`);
  }

  function reorderSpotInDay(dayNum, index, delta) {
    const arr = state.dayBuckets[dayNum];
    const target = index + delta;
    if (target < 0 || target >= arr.length) return;
    const tmp = arr[index];
    arr[index] = arr[target];
    arr[target] = tmp;
    saveState();
    renderAll();
  }

  // Build Itinerary Details object from current state
  function computeCurrentItinerary() {
    const bucketsObj = { 1: [], 2: [], 3: [], 4: [] };
    for (const d of [1, 2, 3, 4]) {
      bucketsObj[d] = (state.dayBuckets[d] || []).map(spotById).filter(Boolean);
    }
    return window.TripPlanner.buildItineraryDetails(
      bucketsObj,
      getHotel(),
      window.TRIP_CONFIG.hsrStation,
      state.arriveTime,
      state.departTime
    );
  }

  // Render Top Controls
  function initControls() {
    const hotelSelect = document.getElementById("hotelSelect");
    hotelSelect.innerHTML = window.TRIP_CONFIG.hotelOptions
      .map((h) => `<option value="${h.id}">${h.name}</option>`)
      .join("");
    hotelSelect.value = state.hotelId;

    document.getElementById("arriveTime").value = state.arriveTime;
    document.getElementById("departTime").value = state.departTime;
    updateHotelProsText();
    updateTransitSummaryPill();

    document.getElementById("btnTransitModal").addEventListener("click", openTransitModal);
    document.getElementById("transitSummaryPill").addEventListener("click", openTransitModal);
    document.getElementById("closeTransitModal").addEventListener("click", closeTransitModal);
    document.getElementById("transitModal").addEventListener("click", (e) => {
      if (e.target.id === "transitModal") closeTransitModal();
    });

    // Category chips
    const catWrap = document.getElementById("categoryChips");
    catWrap.innerHTML = window.TRIP_CONFIG.categories
      .map(
        (c) =>
          `<button class="chip ${uiState.category === c.id ? "active" : ""}" data-cat="${c.id}">${c.icon} ${c.label}</button>`
      )
      .join("");

    // Map day filter pills
    const mapPills = document.getElementById("mapDayPills");
    mapPills.innerHTML =
      `<button class="day-pill active" data-day="all" style="background:#1b4965;color:#fff;">全部四天</button>` +
      window.TRIP_CONFIG.days
        .map(
          (d) =>
            `<button class="day-pill" data-day="${d.day}" style="border-color:${d.color};color:${d.color};">Day ${d.day}</button>`
        )
        .join("");

    // Event listeners
    hotelSelect.addEventListener("change", (e) => {
      state.hotelId = e.target.value;
      updateHotelProsText();
      saveState();
      renderAll();
      showToast(`🏨 已切換住宿區：${getHotel().shortName}，路線與車資已即時重算！`);
    });

    document.getElementById("arriveTime").addEventListener("change", (e) => {
      state.arriveTime = e.target.value || "13:00";
      saveState();
      renderAll();
    });

    document.getElementById("departTime").addEventListener("change", (e) => {
      state.departTime = e.target.value || "16:00";
      saveState();
      renderAll();
    });

    document.getElementById("searchInput").addEventListener("input", (e) => {
      uiState.search = e.target.value.trim().toLowerCase();
      renderSpotsList();
    });

    catWrap.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      uiState.category = btn.dataset.cat;
      catWrap.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      renderSpotsList();
    });

    document.querySelectorAll("[data-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        uiState.scope = btn.dataset.scope;
        document.querySelectorAll("[data-scope]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderSpotsList();
      });
    });

    mapPills.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-day]");
      if (!btn) return;
      const val = btn.dataset.day === "all" ? "all" : Number(btn.dataset.day);
      uiState.mapDayFilter = val;
      mapPills.querySelectorAll(".day-pill").forEach((b) => {
        const isAll = b.dataset.day === "all";
        const dMeta = window.TRIP_CONFIG.days.find((x) => x.day === Number(b.dataset.day));
        const active = (isAll && val === "all") || (!isAll && Number(b.dataset.day) === val);
        b.classList.toggle("active", active);
        if (active) {
          b.style.background = isAll ? "#1b4965" : dMeta.color;
          b.style.color = "#fff";
        } else {
          b.style.background = "#fff";
          b.style.color = isAll ? "#1b4965" : dMeta.color;
        }
      });
      renderMap(computeCurrentItinerary());
    });

    document.getElementById("btnRainMode").addEventListener("click", () => {
      state.rainMode = !state.rainMode;
      applyRainMode();
      saveState();
      showToast(state.rainMode ? "☔ 已開啟雨天備案模式：高亮度標示室內景點！" : "☀️ 已關閉雨天備案模式");
    });

    document.getElementById("btnAutoOptimize").addEventListener("click", () => runAutoOptimize(true));
    document.getElementById("btnFitMap").addEventListener("click", () => fitMapBounds(computeCurrentItinerary()));

    document.getElementById("btnShareLink").addEventListener("click", () => {
      const encoded = encodeStateForUrl(state);
      const url = `${window.location.origin}${window.location.pathname}#state=${encoded}`;
      copyToClipboard(url, "🔗 已複製分享連結！傳給家人打開即可看到目前勾選的行程。");
    });

    document.getElementById("btnCopyLine").addEventListener("click", () => {
      const text = buildLineExportText(computeCurrentItinerary());
      copyToClipboard(text, "💬 已複製 LINE 行程文字！直接貼到家庭群組即可。");
    });

    document.getElementById("btnPrint").addEventListener("click", () => window.print());

    document.getElementById("btnReset").addEventListener("click", () => {
      if (!confirm("確定要重設回預設的精選推薦行程嗎？（自訂新增的景點也會一併清除）")) return;
      state.hotelId = "caowudao";
      state.outboundId = "out-306";
      state.inboundId = "in-317";
      state.arriveTime = "12:15";
      state.departTime = "15:50";
      state.rainMode = false;
      state.customSpots = [];
      state.wishes = {
        "green-museumbrary": ["dad", "mom"],
        "nmns": ["son"],
        "fengjia": ["dad", "mom", "son"]
      };
      initDefaultSelection();
      hotelSelect.value = state.hotelId;
      document.getElementById("arriveTime").value = state.arriveTime;
      document.getElementById("departTime").value = state.departTime;
      updateHotelProsText();
      updateTransitSummaryPill();
      applyRainMode();
      saveState();
      window.location.hash = "";
      renderAll();
      showToast("↺ 已重設回預設推薦行程！");
    });

    // Mobile tabs
    document.querySelectorAll(".mobile-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.dataset.target;
        document.querySelectorAll(".mobile-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        document.querySelectorAll(".panel").forEach((p) => p.classList.remove("mobile-active"));
        document.getElementById(target).classList.add("mobile-active");
        if (target === "panel-map" && map) {
          setTimeout(() => map.invalidateSize(), 120);
        }
      });
    });

    // Modals
    document.getElementById("closeDetailModal").addEventListener("click", closeDetailModal);
    document.getElementById("detailModal").addEventListener("click", (e) => {
      if (e.target.id === "detailModal") closeDetailModal();
    });

    document.getElementById("btnAddSpot").addEventListener("click", () => {
      document.getElementById("addSpotModal").classList.add("open");
    });
    document.getElementById("closeAddModal").addEventListener("click", closeAddModal);
    document.getElementById("cancelAddModal").addEventListener("click", closeAddModal);
    document.getElementById("addSpotModal").addEventListener("click", (e) => {
      if (e.target.id === "addSpotModal") closeAddModal();
    });

    document.getElementById("addSpotForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("newName").value.trim();
      if (!name) return;
      const category = document.getElementById("newCategory").value;
      const [zone, area, latStr, lngStr] = document.getElementById("newAreaPreset").value.split("|");
      const jitter = () => (Math.random() - 0.5) * 0.008;
      const ticketAdult = Math.max(0, Number(document.getElementById("newTicketAdult").value) || 0);
      const isIndoor = document.getElementById("newIndoor").value === "true";
      const newSpot = {
        id: "custom-" + Date.now(),
        name,
        subtitle: "家人自訂新增景點",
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
        reviewHighlight: document.getElementById("newDesc").value.trim() || "家人討論決定新增的口袋名單！",
        description: document.getElementById("newDesc").value.trim() || "家人自訂行程地點。",
        durationHours: Number(document.getElementById("newDuration").value) || 1.5,
        bestTimeSlot: document.getElementById("newBestSlot").value,
        openDays: [0, 1, 2, 3, 4, 5, 6],
        openHoursText: "依現場／Google 地圖公告為主",
        holidayNote: "出發前建議在 Google 地圖確認最新營業時間",
        ticketAdult,
        ticketChild: Math.round(ticketAdult * 0.7),
        ticketNote: ticketAdult > 0 ? `成人約 $${ticketAdult}` : "免費／自由消費",
        transportTip: `位於${area}，建議搭計程車或公車前往。`,
        photo: "assets/photos/calligraphy-greenway.jpg",
        googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("台中 " + name)}`,
        tags: ["自訂景點", isIndoor ? "室內雨備" : "戶外"]
      };
      state.customSpots.push(newSpot);
      closeAddModal();
      document.getElementById("addSpotForm").reset();
      toggleSpotSelection(newSpot.id);
    });
  }

  function updateHotelProsText() {
    const h = getHotel();
    document.getElementById("hotelProsText").textContent = `💡 ${h.shortName}優勢：${h.pros}（往高鐵站：${h.avgTaxiToHsr}）`;
  }

  function applyRainMode() {
    document.body.classList.toggle("rain-mode", state.rainMode);
    document.getElementById("btnRainMode").classList.toggle("active", state.rainMode);
  }

  function closeDetailModal() {
    document.getElementById("detailModal").classList.remove("open");
  }

  function closeAddModal() {
    document.getElementById("addSpotModal").classList.remove("open");
  }

  function openSpotDetail(spotId) {
    const s = spotById(spotId);
    if (!s) return;
    document.getElementById("detailTitle").textContent = s.name;
    const isSel = !!getAssignedDay(s.id);
    document.getElementById("detailBody").innerHTML = `
      <img class="detail-photo" src="${s.photo}" alt="${s.name}" />
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
        <span class="meta-pill">⭐ Google ${s.rating}（${s.reviewCount} 則評論）</span>
        <span class="meta-pill">📍 ${s.area}</span>
        <span class="meta-pill">⏱️ 建議 ${s.durationHours} 小時</span>
        <span class="meta-pill">${s.isIndoor ? "☔ 室內雨天備案" : "☀️ 戶外景點"}</span>
      </div>
      <p style="margin:0 0 10px;font-size:0.9rem;">${s.description}</p>
      <div class="spot-review-quote"><strong>Google 評論精華：</strong>${s.reviewHighlight}</div>
      <div style="font-size:0.84rem;display:grid;gap:6px;margin:10px 0 14px;background:#faf8f4;padding:10px 12px;border-radius:10px;border:1px solid #e6e0d4;">
        <div><strong>🕒 開放時間：</strong>${s.openHoursText}</div>
        <div><strong>📅 休館防呆：</strong>${s.holidayNote}</div>
        <div><strong>🎫 門票花費：</strong>${s.ticketNote}</div>
        <div><strong>🚌 交通方式：</strong>${s.transportTip}</div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <a class="btn btn-outline" href="${s.googleMapsUrl}" target="_blank" rel="noopener">🗺️ 在 Google 地圖看評論與實景照</a>
        <button class="btn ${isSel ? "btn-outline" : "btn-primary"}" id="modalToggleBtn">
          ${isSel ? "✕ 從行程移除" : "＋ 勾選加入行程"}
        </button>
      </div>
    `;
    document.getElementById("modalToggleBtn").addEventListener("click", () => {
      toggleSpotSelection(s.id);
      closeDetailModal();
    });
    document.getElementById("detailModal").classList.add("open");
  }

  // Render Left Panel: Spot Explorer
  function renderSpotsList() {
    const listEl = document.getElementById("spotsList");
    const selectedSet = getSelectedIdSet();
    const spots = allSpots().filter((s) => {
      if (uiState.category !== "all") {
        const cats = [s.category, ...(s.extraCategories || [])];
        if (!cats.includes(uiState.category)) return false;
      }
      if (uiState.scope === "city" && s.isSuburb) return false;
      if (uiState.scope === "suburb" && !s.isSuburb) return false;
      if (uiState.scope === "selected" && !selectedSet.has(s.id)) return false;
      if (uiState.scope === "wished" && !(state.wishes[s.id] && state.wishes[s.id].length > 0)) return false;
      if (uiState.search) {
        const hay = `${s.name} ${s.subtitle} ${s.area} ${s.description} ${s.reviewHighlight} ${(s.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(uiState.search)) return false;
      }
      return true;
    });

    document.getElementById("spotCountLabel").textContent = `顯示 ${spots.length} / ${allSpots().length} 處`;

    if (spots.length === 0) {
      listEl.innerHTML = `<div class="empty-day">找不到符合條件的景點，試著清除搜尋字詞或切換分類喔！</div>`;
      return;
    }

    listEl.innerHTML = spots
      .map((s) => {
        const assignedDay = getAssignedDay(s.id);
        const dayMeta = assignedDay ? window.TRIP_CONFIG.days.find((d) => d.day === assignedDay) : null;
        const w = state.wishes[s.id] || [];
        return `
          <article class="spot-card ${assignedDay ? "selected" : ""} ${s.isIndoor ? "indoor-spot" : "outdoor-spot"}">
            <div class="spot-photo-wrap" data-detail="${s.id}">
              <img src="${s.photo}" alt="${s.name}" loading="lazy" />
              <div class="photo-badges">
                <div class="badge-rating">★ ${s.rating}<span>(${s.reviewCount})</span></div>
                <div class="badge-area">${s.area}</div>
              </div>
              ${assignedDay ? `<div class="badge-day-assigned" style="background:${dayMeta.color};">已排入 Day ${assignedDay}</div>` : ""}
              ${s.isIndoor ? `<div class="badge-indoor">☔ 室內雨備</div>` : ""}
            </div>
            <div class="spot-content">
              <h3 class="spot-name">${s.name}</h3>
              <div class="spot-subtitle">${s.subtitle}</div>
              <div class="spot-meta-row">
                <span class="meta-pill">⏱️ ${s.durationHours} 小時</span>
                <span class="meta-pill">🎫 ${s.ticketAdult === 0 ? "免費" : "$" + s.ticketAdult + "/人"}</span>
                <span class="meta-pill">${s.isSuburb ? "🚲 近郊" : "🏙️ 市區"}</span>
              </div>
              <div class="spot-review-quote">${s.reviewHighlight}</div>
              <div class="spot-actions-row">
                <button class="select-toggle-btn ${assignedDay ? "active" : ""}" data-toggle="${s.id}">
                  ${assignedDay ? "✓ 已加入行程" : "＋ 加入行程"}
                </button>
                <div class="wish-group" title="標記家人最想去的必去願望">
                  <button class="wish-btn ${w.includes("dad") ? "active" : ""}" data-wish="${s.id}" data-member="dad">👨爸</button>
                  <button class="wish-btn ${w.includes("mom") ? "active" : ""}" data-wish="${s.id}" data-member="mom">👩媽</button>
                  <button class="wish-btn ${w.includes("son") ? "active" : ""}" data-wish="${s.id}" data-member="son">👦兒</button>
                </div>
              </div>
              <div class="spot-links-row">
                <button class="text-link" data-detail="${s.id}">📖 詳情與開放時間</button>
                <button class="text-link" data-locate="${s.id}">📍 地圖定位</button>
                <a class="text-link" href="${s.googleMapsUrl}" target="_blank" rel="noopener">🗺️ Google 評論↗</a>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    // Bind card events
    listEl.querySelectorAll("[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => toggleSpotSelection(btn.dataset.toggle));
    });
    listEl.querySelectorAll("[data-wish]").forEach((btn) => {
      btn.addEventListener("click", () => toggleWish(btn.dataset.wish, btn.dataset.member));
    });
    listEl.querySelectorAll("[data-detail]").forEach((el) => {
      el.addEventListener("click", () => openSpotDetail(el.dataset.detail));
    });
    listEl.querySelectorAll("[data-locate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = spotById(btn.dataset.locate);
        if (!s || !map) return;
        // On mobile switch to map tab
        const mapTab = document.querySelector('.mobile-tab[data-target="panel-map"]');
        if (window.innerWidth <= 1220 && mapTab) mapTab.click();
        setTimeout(() => {
          map.setView([s.lat, s.lng], 15, { animate: true });
          L.popup()
            .setLatLng([s.lat, s.lng])
            .setContent(`<strong>${s.name}</strong><br/><small>${s.area}｜建議 ${s.durationHours} 小時</small>`)
            .openOn(map);
        }, 120);
      });
    });
  }

  // Initialize Leaflet Map
  function initMap() {
    map = L.map("map", { zoomControl: true }).setView([24.160, 120.660], 12);

    const nlscTaiwan = L.tileLayer(
      "https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution: "&copy; 內政部國土測繪中心 臺灣通用電子地圖"
      }
    );

    const cartoVoyager = L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
      {
        maxZoom: 19,
        subdomains: "abcd",
        attribution: "&copy; OpenStreetMap &copy; CARTO"
      }
    );

    const esriSat = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution: "&copy; Esri World Imagery"
      }
    );

    nlscTaiwan.addTo(map);
    L.control
      .layers(
        {
          "🇹🇼 臺灣通用地圖（繁體中文）": nlscTaiwan,
          "🗺️ 清爽旅遊地圖（Carto）": cartoVoyager,
          "🛰️ 衛星影像": esriSat
        },
        null,
        { position: "topright" }
      )
      .addTo(map);

    routesLayer = L.layerGroup().addTo(map);
    markersLayer = L.layerGroup().addTo(map);

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (map) map.invalidateSize();
      }, 150);
    });
  }

  // Fetch real road polyline via public OSRM (with graceful fallback to straight polyline)
  async function fetchRoadGeometry(points) {
    if (points.length < 2) return null;
    const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join("|");
    if (routeCache.has(key)) return routeCache.get(key);

    const coords = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(";");
    const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error("OSRM status " + res.status);
      const data = await res.json();
      if (data.routes && data.routes[0] && data.routes[0].geometry) {
        const latlngs = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        routeCache.set(key, latlngs);
        return latlngs;
      }
    } catch (e) {
      // Fallback silently
    }
    return null;
  }

  async function renderMap(itinerary) {
    if (!map) return;
    const mySeq = ++renderSeq;
    markersLayer.clearLayers();
    routesLayer.clearLayers();

    const hotel = getHotel();
    const hsr = window.TRIP_CONFIG.hsrStation;
    const selectedSet = getSelectedIdSet();

    // 1. Anchor markers: HSR & Hotel
    const hsrIcon = L.divIcon({
      className: "",
      html: `<div class="anchor-marker" style="background:#b91c1c;">🚄 高鐵台中站</div>`,
      iconSize: [104, 26],
      iconAnchor: [52, 13]
    });
    L.marker([hsr.lat, hsr.lng], { icon: hsrIcon, zIndexOffset: 500 })
      .bindPopup(`<strong>${hsr.name}</strong><br/><small>${hsr.note}</small>`)
      .addTo(markersLayer);

    const hotelIcon = L.divIcon({
      className: "",
      html: `<div class="anchor-marker" style="background:#0f172a;">🏨 ${hotel.shortName}</div>`,
      iconSize: [116, 26],
      iconAnchor: [58, 13]
    });
    L.marker([hotel.lat, hotel.lng], { icon: hotelIcon, zIndexOffset: 500 })
      .bindPopup(`<strong>預設住宿區：${hotel.name}</strong><br/><small>${hotel.pros}</small>`)
      .addTo(markersLayer);

    // 2. Unselected spots as subtle gray dots
    allSpots().forEach((s) => {
      if (selectedSet.has(s.id)) return;
      const dotIcon = L.divIcon({
        className: "",
        html: `<div class="unselected-dot" title="${s.name}"></div>`,
        iconSize: [14, 14],
        iconAnchor: [7, 7]
      });
      L.marker([s.lat, s.lng], { icon: dotIcon })
        .bindPopup(
          `<strong>${s.name}</strong> <span style="color:#d97706;">★${s.rating}</span><br/>
           <small>${s.area}｜建議 ${s.durationHours} 小時</small><br/>
           <button onclick="window.__quickAddSpot('${s.id}')" style="margin-top:6px;padding:3px 8px;border-radius:6px;border:none;background:#1b4965;color:#fff;cursor:pointer;font-size:12px;">＋ 加入行程</button>`
        )
        .addTo(markersLayer);
    });

    // 3. Selected spots + routes per day
    const activeDays = itinerary.days.filter(
      (d) => uiState.mapDayFilter === "all" || d.day === uiState.mapDayFilter
    );

    // Draw numbered markers
    activeDays.forEach((dayObj) => {
      dayObj.items.forEach((item) => {
        const s = item.spot;
        const icon = L.divIcon({
          className: "",
          html: `<div class="custom-marker" style="width:28px;height:28px;background:${dayObj.color};">${dayObj.day}-${item.order}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });
        L.marker([s.lat, s.lng], { icon, zIndexOffset: 300 + dayObj.day * 10 })
          .bindPopup(
            `<strong>Day ${dayObj.day} 第 ${item.order} 站｜${s.name}</strong><br/>
             <small>⏰ ${item.startClock}–${item.endClock}（${s.durationHours} 小時）</small><br/>
             <small>${s.transportTip}</small><br/>
             <a href="${s.googleMapsUrl}" target="_blank" rel="noopener" style="color:#1b4965;font-weight:700;">🗺️ 開啟 Google 地圖導航↗</a>`
          )
          .addTo(markersLayer);
      });
    });

    // Render route advice panel
    renderRouteAdvice(activeDays);

    // Draw polylines (try real road route via OSRM, fallback to dashed line)
    let usedRealRoad = false;
    for (const dayObj of activeDays) {
      if (dayObj.items.length === 0) continue;
      const waypoints = [dayObj.startPoint, ...dayObj.items.map((i) => i.spot), dayObj.endPoint];
      const roadCoords = await fetchRoadGeometry(waypoints);
      if (mySeq !== renderSeq) return; // stale async render

      if (roadCoords) {
        usedRealRoad = true;
        L.polyline(roadCoords, {
          color: dayObj.color,
          weight: uiState.mapDayFilter === "all" ? 4 : 5,
          opacity: 0.85
        })
          .bindTooltip(`${dayObj.label} 最順道路路徑（約 ${dayObj.dayRoadKm} km）`)
          .addTo(routesLayer);
      } else {
        L.polyline(
          waypoints.map((p) => [p.lat, p.lng]),
          {
            color: dayObj.color,
            weight: 3.5,
            opacity: 0.8,
            dashArray: "7 7"
          }
        )
          .bindTooltip(`${dayObj.label} 順遊路徑（約 ${dayObj.dayRoadKm} km）`)
          .addTo(routesLayer);
      }
    }

    document.getElementById("routeModeTag").textContent = usedRealRoad
      ? "已繪製實際道路路徑"
      : "順遊直線導引";
  }

  function fitMapBounds(itinerary) {
    if (!map) return;
    const pts = [getHotel(), window.TRIP_CONFIG.hsrStation];
    itinerary.days.forEach((d) => {
      if (uiState.mapDayFilter === "all" || d.day === uiState.mapDayFilter) {
        d.items.forEach((i) => pts.push(i.spot));
      }
    });
    const bounds = L.latLngBounds(pts.map((p) => [p.lat, p.lng]));
    map.fitBounds(bounds.pad(0.18));
  }

  function renderRouteAdvice(activeDays) {
    const ul = document.getElementById("routeAdviceList");
    const lines = [];
    activeDays.forEach((d) => {
      d.tips.forEach((t) => {
        lines.push(`<li><strong style="color:${d.color};">Day ${d.day}：</strong>${t}</li>`);
      });
    });
    if (lines.length === 0) {
      ul.innerHTML = `<li>勾選左側景點後，這裡會自動顯示每天最順路徑與交通建議。</li>`;
    } else {
      ul.innerHTML = lines.join("");
    }
  }

  // Render Right Panel: 4-Day Itinerary
  function renderItinerary(itinerary) {
    const data = itinerary || computeCurrentItinerary();
    document.getElementById("sumSpots").textContent = `${data.summary.totalSpots} 站`;
    document.getElementById("sumTicket").textContent = `$${data.summary.totalTicketFamily.toLocaleString()}`;
    document.getElementById("sumTaxi").textContent = `約 $${data.summary.totalTaxiEst.toLocaleString()}`;

    const container = document.getElementById("itineraryBody");
    container.innerHTML = data.days
      .map((d) => {
        const startIcon = d.day === 1 ? "🚄" : "🏨";
        const endIcon = d.day === 4 ? "🚄" : "🏨";
        const outOpt = getSelectedOutbound();
        const inOpt = getSelectedInbound();
        const startLabel =
          d.day === 1
            ? `高鐵臺中站抵達 ${state.arriveTime}（${outOpt.traDepart} 臺東搭 ${outOpt.traTrain.split("（")[0]} 轉高鐵）`
            : `住宿出發（${d.startPoint.shortName}・09:30）`;
        const endLabel =
          d.day === 4
            ? `高鐵臺中站搭車 ${state.departTime}（左營轉 ${inOpt.traTrain.split("（")[0]}・${inOpt.traArrive} 回到臺東）`
            : `返回住宿休息（${d.endPoint.shortName}）`;

        const itemsHtml =
          d.items.length === 0
            ? `<div class="empty-day">尚未安排景點 — 從左側勾選加入，或將其他天景點移來這天。</div>`
            : `
              <div class="anchor-row">${startIcon} ${startLabel}</div>
              ${d.items
                .map((item, idx) => {
                  const s = item.spot;
                  const w = state.wishes[s.id] || [];
                  const wishBadges = w
                    .map((m) => (m === "dad" ? "👨" : m === "mom" ? "👩" : "👦"))
                    .join("");
                  return `
                    <div class="leg-connector">${item.legFromPrev.icon} ${item.legFromPrev.transitText}</div>
                    <div class="stop-item">
                      <div class="stop-top">
                        <span class="stop-time">${item.startClock}–${item.endClock}</span>
                        <span class="stop-title">${idx + 1}. ${s.name} ${wishBadges ? `<span title="家人必去願望">${wishBadges}</span>` : ""}</span>
                      </div>
                      <div class="stop-sub">
                        📍 ${s.area}｜⏱️ ${s.durationHours}h｜🎫 ${item.ticketSum === 0 ? "免費" : `一家三口約 $${item.ticketSum}`} ${s.isIndoor ? "｜☔ 室內" : ""}
                      </div>
                      ${item.spotWarnings.map((wMsg) => `<div class="stop-warn-inline">⚠️ ${wMsg}</div>`).join("")}
                      <div class="stop-controls">
                        <select data-move-spot="${s.id}" data-from-day="${d.day}" title="移動到其他天">
                          ${[1, 2, 3, 4]
                            .map((n) => `<option value="${n}" ${n === d.day ? "selected" : ""}>移至 Day ${n}</option>`)
                            .join("")}
                        </select>
                        <button class="mini-btn" data-up="${d.day}:${idx}" ${idx === 0 ? "disabled" : ""}>↑ 上移</button>
                        <button class="mini-btn" data-down="${d.day}:${idx}" ${idx === d.items.length - 1 ? "disabled" : ""}>↓ 下移</button>
                        <button class="mini-btn danger" data-remove="${s.id}">✕ 移除</button>
                      </div>
                    </div>
                  `;
                })
                .join("")}
              ${d.legToEnd ? `<div class="leg-connector">${d.legToEnd.icon} ${d.legToEnd.transitText}</div>` : ""}
              <div class="anchor-row">${endIcon} ${endLabel}</div>
            `;

        return `
          <div class="day-card">
            <div class="day-card-header" style="background:${d.color};">
              <h3>${d.label}</h3>
              <span class="pace-badge ${d.pace.level}">${d.pace.label}</span>
            </div>
            <div class="day-stats-bar">
              <span>📍 ${d.items.length} 站</span>
              <span>⏱️ 遊玩 ${d.dayPlayHours}h</span>
              <span>🛣️ 約 ${d.dayRoadKm} km</span>
              <span>🚕 車資約 $${d.dayTaxiEst}</span>
            </div>
            ${
              d.warnings.length > 0
                ? `<div class="day-warnings">⚠️ <strong>提醒：</strong>${d.warnings.join("；")}</div>`
                : ""
            }
            <div class="timeline-list">${itemsHtml}</div>
          </div>
        `;
      })
      .join("");

    // Bind itinerary controls
    container.querySelectorAll("[data-move-spot]").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        moveSpotToDay(sel.dataset.moveSpot, Number(sel.dataset.fromDay), Number(e.target.value));
      });
    });
    container.querySelectorAll("[data-up]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [d, idx] = btn.dataset.up.split(":").map(Number);
        reorderSpotInDay(d, idx, -1);
      });
    });
    container.querySelectorAll("[data-down]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [d, idx] = btn.dataset.down.split(":").map(Number);
        reorderSpotInDay(d, idx, 1);
      });
    });
    container.querySelectorAll("[data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => toggleSpotSelection(btn.dataset.remove));
    });
  }

  function buildLineExportText(itinerary) {
    const hotel = getHotel();
    const outOpt = getSelectedOutbound();
    const inOpt = getSelectedInbound();
    const fares = getTransitFamilyFares();
    const lines = [
      `🚄 2027 台中四天三夜家庭旅行（1/27 三 ～ 1/30 六）`,
      `🏨 住宿參考區：${hotel.name}`,
      `🚆 去程 1/27：${outOpt.traDepart} 臺東（${outOpt.traTrain}）➔ ${outOpt.traArrive} 新左營轉高鐵（緩衝${outOpt.transferMins}分）➔ ${outOpt.hsrArrive} 抵達高鐵臺中`,
      `🚆 回程 1/30：${inOpt.hsrDepart} 高鐵臺中 ➔ ${inOpt.hsrArrive} 左營轉台鐵（緩衝${inOpt.transferMins}分，${inOpt.traTrain}）➔ ${inOpt.traArrive} 回到臺東`,
      `💰 雙鐵來回（2大1小）：約 $${fares.total.toLocaleString()}｜景點門票：$${itinerary.summary.totalTicketFamily}｜市區計程車上限：$${itinerary.summary.totalTaxiEst}`,
      ``
    ];
    itinerary.days.forEach((d) => {
      lines.push(`【${d.label}】(${d.items.length}站・約${d.dayRoadKm}km)`);
      if (d.items.length === 0) {
        lines.push(`  （尚未安排）`);
      } else {
        d.items.forEach((item, idx) => {
          lines.push(`  ${idx + 1}. ${item.startClock}-${item.endClock} ${item.spot.name}（${item.spot.area}）`);
        });
      }
      lines.push(``);
    });
    return lines.join("\n");
  }

  function copyToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg))
        .catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    showToast(successMsg);
  }

  function renderAll() {
    const itinerary = computeCurrentItinerary();
    renderSpotsList();
    renderItinerary(itinerary);
    renderMap(itinerary);
  }

  // Expose quick add for map popup
  window.__quickAddSpot = (id) => toggleSpotSelection(id);

  // Boot
  document.addEventListener("DOMContentLoaded", () => {
    loadState();
    initControls();
    applyRainMode();
    initMap();
    const itinerary = computeCurrentItinerary();
    renderSpotsList();
    renderItinerary(itinerary);
    renderMap(itinerary);
    fitMapBounds(itinerary);
  });
})();

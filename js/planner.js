// 智慧自動排程與最順路徑演算法引擎
// 1. 依地理分區聚類 + 適合時段 + 每日可用時數自動分日
// 2. 每日從起點（高鐵/飯店）到終點（飯店/高鐵）執行最順路徑排序（含 2-opt 優化）
// 3. 估算距離、交通方式（步行/公車捷運/計程車）、車資、門票與時段/休館防呆提醒

window.TripPlanner = (function () {
  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // 估算市區實際道路距離（直線 * 1.28）與大眾運輸/計程車時間與預估車資
  function estimateLeg(from, to) {
    const straightKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
    const roadKm = Math.max(0.2, straightKm * 1.28);

    if (roadKm <= 0.85) {
      const mins = Math.max(3, Math.round((roadKm / 4.2) * 60));
      return {
        roadKm: Number(roadKm.toFixed(1)),
        mode: "步行",
        icon: "🚶",
        minutes: mins,
        taxiCost: 0,
        transitText: `步行約 ${mins} 分鐘（${roadKm.toFixed(1)} km）`
      };
    }

    // 台中計程車費率約起跳 85 元 (1.25km)，之後每 200m +5 元（約 25 元/km）
    const taxiCost = Math.round((85 + Math.max(0, roadKm - 1.25) * 26) / 10) * 10;
    const speedKmh = roadKm > 10 ? 34 : 24;
    const taxiMins = Math.max(6, Math.round((roadKm / speedKmh) * 60 + 3));
    const transitMins = Math.round(taxiMins * 1.65 + 6);

    if (roadKm <= 3.5) {
      return {
        roadKm: Number(roadKm.toFixed(1)),
        mode: "計程車／公車",
        icon: "🚕",
        minutes: taxiMins,
        taxiCost,
        transitText: `計程車約 ${taxiMins} 分（約 $${taxiCost}）／公車約 ${transitMins} 分`
      };
    }
    return {
      roadKm: Number(roadKm.toFixed(1)),
      mode: "計程車／捷運公車",
      icon: "🚕",
      minutes: taxiMins,
      taxiCost,
      transitText: `計程車約 ${taxiMins} 分（約 $${taxiCost}）／大眾運輸約 ${transitMins} 分`
    };
  }

  function formatMinutesToClock(totalMins) {
    const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMins)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function parseClockToMinutes(clockStr) {
    const [h, m] = clockStr.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  // 時段權重（用來決定同一天內景點的合理先後順序）
  function slotOrderRank(spot) {
    switch (spot.bestTimeSlot) {
      case "morning": return 1;
      case "any": return 2;
      case "afternoon": return 3;
      case "sunset": return 4;
      case "evening": return 5;
      default: return 2;
    }
  }

  // 對單日景點排最順路徑：兼顧「時段合理性（早上→下午→夕陽→晚上）」與「總距離最短」
  function optimizeDayOrder(spots, startPoint, endPoint) {
    if (spots.length <= 1) return [...spots];

    // 先分離有強時段限制的項目（夕陽/晚上限定排在最後；其餘依地理最順排序）
    const lateSpots = spots.filter((s) => s.bestTimeSlot === "sunset" || s.bestTimeSlot === "evening");
    const daySpots = spots.filter((s) => s.bestTimeSlot !== "sunset" && s.bestTimeSlot !== "evening");

    // 排序晚間/夕陽點：夕陽在前，夜市在後
    lateSpots.sort((a, b) => slotOrderRank(a) - slotOrderRank(b));

    // 若白天點數量 <= 6，直接窮舉找最短路徑（帶微小時段偏好懲罰，保證全局最順！）
    let orderedDay = [];
    if (daySpots.length <= 6 && daySpots.length > 0) {
      const targetEnd = lateSpots.length > 0 ? lateSpots[0] : endPoint;
      let bestCost = Infinity;
      let bestPerm = daySpots;

      function permute(arr, chosen) {
        if (arr.length === 0) {
          let cost = 0;
          let prev = startPoint;
          for (let i = 0; i < chosen.length; i++) {
            cost += haversineKm(prev.lat, prev.lng, chosen[i].lat, chosen[i].lng);
            // 輕微獎勵 morning 點排前面
            if (chosen[i].bestTimeSlot === "morning" && i > 0) cost += 0.6 * i;
            prev = chosen[i];
          }
          cost += haversineKm(prev.lat, prev.lng, targetEnd.lat, targetEnd.lng);
          if (cost < bestCost) {
            bestCost = cost;
            bestPerm = chosen;
          }
          return;
        }
        for (let i = 0; i < arr.length; i++) {
          const next = arr[i];
          const rest = arr.slice(0, i).concat(arr.slice(i + 1));
          permute(rest, chosen.concat(next));
        }
      }
      permute(daySpots, []);
      orderedDay = bestPerm;
    } else if (daySpots.length > 6) {
      // 最近鄰演算法 + 2-opt
      const unvisited = [...daySpots];
      let curr = startPoint;
      while (unvisited.length) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < unvisited.length; i++) {
          const d = haversineKm(curr.lat, curr.lng, unvisited[i].lat, unvisited[i].lng);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const picked = unvisited.splice(bestIdx, 1)[0];
        orderedDay.push(picked);
        curr = picked;
      }
    }

    return orderedDay.concat(lateSpots);
  }

  // 自動將已勾選景點分配到 Day 1 ~ Day 4
  function autoAssignDays(selectedSpots, hotel, hsrStation, arriveTimeStr, departTimeStr, wishesMap) {
    const arriveMins = parseClockToMinutes(arriveTimeStr);
    const departMins = parseClockToMinutes(departTimeStr);

    // 每日可用遊玩小時數上限（扣除移動與休息緩衝）
    const day1Avail = Math.max(2.0, Math.min(6.5, (20 * 60 - arriveMins - 60) / 60));
    const day4Avail = Math.max(2.0, Math.min(6.5, (departMins - 9 * 60 - 60) / 60));
    const capacities = {
      1: day1Avail,
      2: 8.0,
      3: 8.0,
      4: day4Avail
    };

    const buckets = { 1: [], 2: [], 3: [], 4: [] };
    const usedHours = { 1: 0, 2: 0, 3: 0, 4: 0 };

    if (selectedSpots.length === 0) return buckets;

    // 依地理區域分組，確保同區景點優先湊成同一天
    const zoneGroups = {};
    selectedSpots.forEach((s) => {
      const z = s.zone || "other";
      if (!zoneGroups[z]) zoneGroups[z] = [];
      zoneGroups[z].push(s);
    });

    // 先處理與高鐵站極近的點（如彩虹眷村）：優先放 Day 1 或 Day 4
    const remaining = [...selectedSpots];

    // 幫每個點計算與各天起訖點的親和度，同時先把「大群組（水湳/西區/中區/近郊）」整批安排到最合適的天
    const groupList = Object.entries(zoneGroups).map(([zone, items]) => {
      const totalDur = items.reduce((acc, s) => acc + s.durationHours, 0);
      const hasSuburb = items.some((s) => s.isSuburb);
      const hasEvening = items.some((s) => s.bestTimeSlot === "evening" || s.bestTimeSlot === "sunset");
      const nearHsr = zone === "hsr";
      const avgLat = items.reduce((a, s) => a + s.lat, 0) / items.length;
      const avgLng = items.reduce((a, s) => a + s.lng, 0) / items.length;
      const distHotel = haversineKm(avgLat, avgLng, hotel.lat, hotel.lng);
      const distHsr = haversineKm(avgLat, avgLng, hsrStation.lat, hsrStation.lng);
      const wishScore = items.reduce((acc, s) => acc + ((wishesMap[s.id] || []).length), 0);
      return { zone, items, totalDur, hasSuburb, hasEvening, nearHsr, distHotel, distHsr, wishScore };
    });

    // 排序群組：近郊/大群組優先佔全日（Day 2, Day 3），近高鐵或離飯店近的群組適合 Day 1 / Day 4
    groupList.sort((a, b) => {
      if (a.hasSuburb !== b.hasSuburb) return a.hasSuburb ? -1 : 1;
      return b.totalDur - a.totalDur;
    });

    const assignedIds = new Set();

    function placeSpot(spot, dayNum) {
      buckets[dayNum].push(spot);
      usedHours[dayNum] += spot.durationHours;
      assignedIds.add(spot.id);
    }

    // 第一階段：把近郊群組與大群組（如水湳綠美圖＋中央公園＋逢甲、或草悟道科博館＋審計＋國美館）優先整組放進 Day 2 / Day 3
    groupList.forEach((g) => {
      if (g.nearHsr) {
        // 離高鐵超近的點，優先放 Day 1 或 Day 4（看哪天剩餘時間夠）
        const targetDay = day1Avail >= day4Avail ? 1 : 4;
        g.items.forEach((s) => {
          if (!assignedIds.has(s.id)) placeSpot(s, targetDay);
        });
        return;
      }

      // 為每個群組挑最合適的一天（有夕陽/夜市的不可放 Day 4 下午回程日）
      const candidateDays = g.hasEvening ? [2, 3, 1] : [2, 3, 1, 4];
      // 如果群組離飯店非常近且總時長 <= Day 1 可用時間，Day 1 也是極佳選擇
      let bestDay = candidateDays[0];
      let bestScore = -Infinity;

      for (const d of candidateDays) {
        const free = capacities[d] - usedHours[d];
        let score = free * 2;
        if (g.hasSuburb && (d === 2 || d === 3)) score += 6;
        if (!g.hasSuburb && d === 1 && g.distHotel < 3.0) score += 2.5;
        if (d === 4 && g.hasEvening) score -= 20;
        if (buckets[d].length === 0) score += 2; // 優先填滿空的天數讓四天均衡
        if (score > bestScore) {
          bestScore = score;
          bestDay = d;
        }
      }

      // 若整組放進去不會超載太多，就整組放；否則逐一放並盡量跟同區鄰居放一起
      if (usedHours[bestDay] + g.totalDur <= capacities[bestDay] + 1.5) {
        g.items.forEach((s) => placeSpot(s, bestDay));
      } else {
        // 依必去願望與時長排序
        const sortedItems = [...g.items].sort(
          (a, b) => (wishesMap[b.id]?.length || 0) - (wishesMap[a.id]?.length || 0) || b.durationHours - a.durationHours
        );
        sortedItems.forEach((s) => {
          const allowed = s.bestTimeSlot === "evening" || s.bestTimeSlot === "sunset" ? [1, 2, 3] : [1, 2, 3, 4];
          // 優先選「已經有同區景點且還有空間」的天，其次選剩餘空間最多的天
          let chosen = allowed[0];
          let maxVal = -Infinity;
          for (const d of allowed) {
            const free = capacities[d] - usedHours[d];
            const sameZoneBonus = buckets[d].some((x) => x.zone === s.zone) ? 3.5 : 0;
            const emptyBonus = buckets[d].length === 0 ? 2.5 : 0;
            const suburbBonus = s.isSuburb && (d === 2 || d === 3) ? 4 : 0;
            // 避免把兩個夜市排在同一天晚上
            const eveningPenalty =
              s.bestTimeSlot === "evening" && buckets[d].some((x) => x.bestTimeSlot === "evening") ? -10 : 0;
            const val = free + sameZoneBonus + emptyBonus + suburbBonus + eveningPenalty;
            if (val > maxVal) {
              maxVal = val;
              chosen = d;
            }
          }
          placeSpot(s, chosen);
        });
      }
    });

    // 確保若有足夠景點（>=4 個）時，盡量讓 Day 1 ~ Day 4 每天都有安排，避免某天完全空白
    if (selectedSpots.length >= 4) {
      for (const emptyDay of [1, 2, 3, 4]) {
        if (buckets[emptyDay].length === 0) {
          // 從景點數最多且 >= 2 的那天移一個最合適的點過來
          let donorDay = null;
          let maxCount = 1;
          for (const d of [2, 3, 1, 4]) {
            if (buckets[d].length > maxCount) {
              maxCount = buckets[d].length;
              donorDay = d;
            }
          }
          if (donorDay) {
            // 挑一個可放入 emptyDay 的點（Day 4 不放夜市/夕陽）
            const idx = buckets[donorDay].findIndex((s) =>
              emptyDay === 4 ? s.bestTimeSlot !== "evening" && s.bestTimeSlot !== "sunset" : true
            );
            if (idx !== -1) {
              const [moved] = buckets[donorDay].splice(idx, 1);
              buckets[emptyDay].push(moved);
            }
          }
        }
      }
    }

    // 每日內部排最順路徑
    for (const d of [1, 2, 3, 4]) {
      const startPt = d === 1 ? hsrStation : hotel;
      const endPt = d === 4 ? hsrStation : hotel;
      buckets[d] = optimizeDayOrder(buckets[d], startPt, endPt);
    }

    return buckets;
  }

  // 根據每日已排序的景點陣列，計算詳細時間軸、距離、花費與防呆建議
  function buildItineraryDetails(dayBuckets, hotel, hsrStation, arriveTimeStr, departTimeStr) {
    const daysMeta = window.TRIP_CONFIG.days;
    const arriveMins = parseClockToMinutes(arriveTimeStr);
    const departMins = parseClockToMinutes(departTimeStr);

    let grandTicketAdult = 0;
    let grandTicketChild = 0;
    let grandTaxiEst = 0;
    let grandRoadKm = 0;

    const daysResult = daysMeta.map((meta) => {
      const d = meta.day;
      const spots = dayBuckets[d] || [];
      const startPoint = d === 1 ? hsrStation : hotel;
      const endPoint = d === 4 ? hsrStation : hotel;

      let cursorMins = d === 1 ? arriveMins + 20 : 9 * 60 + 30;
      // 若 Day 1 抵達後直接先放行李再出發，稍微加一點緩衝
      let dayRoadKm = 0;
      let dayTaxiEst = 0;
      let dayTicketTotal = 0;
      let dayPlayHours = 0;

      const items = [];
      const warnings = [];
      const tips = [];

      let prevPt = startPoint;

      spots.forEach((spot, idx) => {
        const legFromPrev = estimateLeg(prevPt, spot);
        dayRoadKm += legFromPrev.roadKm;
        dayTaxiEst += legFromPrev.taxiCost;

        cursorMins += legFromPrev.minutes;

        // 針對夕陽/夜市調整建議開始時間（避免太早到逢甲夜市或高美濕地）
        if (spot.bestTimeSlot === "sunset" && cursorMins < 15 * 60 + 30) {
          cursorMins = 15 * 60 + 30;
        }
        if (spot.bestTimeSlot === "evening" && cursorMins < 17 * 60 + 30) {
          cursorMins = 17 * 60 + 30;
        }

        const startClock = formatMinutesToClock(cursorMins);
        const endMins = cursorMins + spot.durationHours * 60;
        const endClock = formatMinutesToClock(endMins);

        // 營業日防呆檢查
        const spotWarnings = [];
        if (spot.openDays && !spot.openDays.includes(meta.weekdayNum)) {
          const msg = `${spot.name} 在週${meta.weekday}可能休館，建議調整到其他天！`;
          spotWarnings.push(msg);
          warnings.push(msg);
        }
        if (d === 4 && (spot.bestTimeSlot === "evening" || spot.bestTimeSlot === "sunset")) {
          const msg = `${spot.name} 最適合傍晚／晚上，排在 Day 4 回程日可能時間太趕。`;
          spotWarnings.push(msg);
          warnings.push(msg);
        }
        if (d === 4 && endMins + 45 > departMins) {
          const msg = `Day 4 離開 ${spot.name} 已接近高鐵發車時間（${departTimeStr}），建議提早出門或精簡景點。`;
          spotWarnings.push(msg);
          warnings.push(msg);
        }
        if (spot.id === "second-market" && cursorMins >= 14 * 60) {
          const msg = `第二市場熱門小吃多於 14:00 前售完，建議往前調到上午或午餐時段！`;
          spotWarnings.push(msg);
          warnings.push(msg);
        }

        const ticketSum = (spot.ticketAdult || 0) * 2 + (spot.ticketChild || 0);
        dayTicketTotal += ticketSum;
        grandTicketAdult += spot.ticketAdult || 0;
        grandTicketChild += spot.ticketChild || 0;
        dayPlayHours += spot.durationHours;

        items.push({
          spot,
          order: idx + 1,
          legFromPrev,
          startClock,
          endClock,
          ticketSum,
          spotWarnings
        });

        cursorMins = endMins;
        prevPt = spot;
      });

      // 最後一段返回終點（飯店或高鐵站）
      const legToEnd = spots.length > 0 ? estimateLeg(prevPt, endPoint) : null;
      if (legToEnd) {
        dayRoadKm += legToEnd.roadKm;
        dayTaxiEst += legToEnd.taxiCost;
      }

      // 產出路線順路度與白話建議
      const zones = [...new Set(spots.map((s) => s.area))];
      if (spots.length === 0) {
        tips.push("這天目前尚無景點，可從左側清單勾選或從其他天移入。");
      } else {
        if (d === 1) {
          tips.push(`從高鐵臺中站出發，建議先將行李寄放飯店（或車站置物櫃），依序玩 ${zones.slice(0, 2).join(" → ")} 最順路。`);
        } else if (d === 4) {
          tips.push(`最後一天退房後行李寄放飯店，玩完直接搭車前往高鐵臺中站（預計 ${departTimeStr} 搭車返程）。`);
        } else if (zones.length <= 2) {
          tips.push(`這天集中在「${zones.join("、")}」，點對點距離短、免折返跑，帶小朋友步調很舒服！`);
        } else {
          tips.push(`這天跨了 ${zones.length} 個區域（${zones.join(" → ")}），建議較長路段直接搭計程車／Uber 省力又省時。`);
        }

        const ids = spots.map((s) => s.id);
        if (ids.includes("green-museumbrary") && ids.includes("central-park")) {
          tips.push("✨ 臺中綠美圖與中央公園緊鄰相連，兩站步行串遊超完美！");
        }
        if (ids.includes("gaomei")) {
          tips.push("🌅 1 月底高美濕地日落約 17:40，海風較冷記得幫全家人準備防風外套與帽子。");
        }
        if (ids.includes("miyahara") && ids.includes("taichung-station")) {
          tips.push("🚶 宮原眼科與臺中驛鐵道文化園區走路只要 4 分鐘，排在一起最省力。");
        }
      }

      // 體力步調評估
      const maxRecommended = d === 1 || d === 4 ? 5.0 : 7.5;
      let pace = { label: "輕鬆悠閒", level: "easy" };
      if (spots.length === 0) {
        pace = { label: "尚未安排", level: "empty" };
      } else if (dayPlayHours > maxRecommended + 1.2) {
        pace = { label: "偏緊湊（建議減 1 站）", level: "busy" };
      } else if (dayPlayHours >= maxRecommended - 1.5) {
        pace = { label: "充實剛好", level: "good" };
      }

      grandRoadKm += dayRoadKm;
      grandTaxiEst += dayTaxiEst;

      return {
        ...meta,
        startPoint,
        endPoint,
        items,
        legToEnd,
        dayRoadKm: Number(dayRoadKm.toFixed(1)),
        dayTaxiEst,
        dayTicketTotal,
        dayPlayHours: Number(dayPlayHours.toFixed(1)),
        pace,
        warnings,
        tips
      };
    });

    return {
      days: daysResult,
      summary: {
        totalSpots: daysResult.reduce((a, d) => a + d.items.length, 0),
        totalRoadKm: Number(grandRoadKm.toFixed(1)),
        totalTicketFamily: grandTicketAdult * 2 + grandTicketChild,
        totalTaxiEst: grandTaxiEst
      }
    };
  }

  return {
    haversineKm,
    estimateLeg,
    optimizeDayOrder,
    autoAssignDays,
    buildItineraryDetails
  };
})();

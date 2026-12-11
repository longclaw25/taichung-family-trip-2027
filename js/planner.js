// 智慧排程、最順路徑與 6 大邏輯防呆引擎（含一鍵建議修正）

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

  function getZoneBucket(spot) {
    if (!spot) return "west";
    if (spot.isSuburb || (spot.zone && spot.zone.includes("suburb"))) return "suburb";
    return spot.zone || "west";
  }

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

    const taxiCost = Math.round((85 + Math.max(0, roadKm - 1.25) * 26) / 10) * 10;
    const speedKmh = roadKm > 10 ? 34 : 24;
    const taxiMins = Math.max(6, Math.round((roadKm / speedKmh) * 60 + 3));
    const transitMins = Math.round(taxiMins * 1.65 + 6);

    return {
      roadKm: Number(roadKm.toFixed(1)),
      mode: roadKm <= 3.5 ? "計程車／公車" : "計程車／大眾運輸",
      icon: "🚕",
      minutes: taxiMins,
      taxiCost,
      transitText: `計程車約 ${taxiMins} 分（約 $${taxiCost}）／公車捷運約 ${transitMins} 分`
    };
  }

  function formatMinutesToClock(totalMins) {
    const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMins)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function parseClockToMinutes(clockStr) {
    const [h, m] = (clockStr || "09:00").split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  }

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

  function optimizeDayOrder(spots, startPoint, endPoint) {
    if (spots.length <= 1) return [...spots];

    const lateSpots = spots.filter((s) => s.bestTimeSlot === "sunset" || s.bestTimeSlot === "evening");
    const daySpots = spots.filter((s) => s.bestTimeSlot !== "sunset" && s.bestTimeSlot !== "evening");

    lateSpots.sort((a, b) => slotOrderRank(a) - slotOrderRank(b));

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
            if (chosen[i].bestTimeSlot === "morning" && i > 0) cost += 0.8 * i;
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
          permute(arr.slice(0, i).concat(arr.slice(i + 1)), chosen.concat(arr[i]));
        }
      }
      permute(daySpots, []);
      orderedDay = bestPerm;
    } else if (daySpots.length > 6) {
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

  function findLightestDay(dayBuckets, excludeDay, allowEveningOnly = false) {
    const candidates = allowEveningOnly ? [1, 2, 3] : [2, 3, 1, 4];
    let best = candidates.find((d) => d !== excludeDay) || 2;
    let minHours = Infinity;
    for (const d of candidates) {
      if (d === excludeDay) continue;
      const hrs = (dayBuckets[d] || []).reduce((acc, s) => acc + s.durationHours, 0);
      if (hrs < minHours) {
        minHours = hrs;
        best = d;
      }
    }
    return best;
  }

  function buildItineraryDetails(dayBuckets, hotel, hsrStation, arriveTimeStr, departTimeStr) {
    const daysMeta = window.TRIP_CONFIG.days;
    const arriveMins = parseClockToMinutes(arriveTimeStr);
    const departMins = parseClockToMinutes(departTimeStr);

    let grandTicketAdult = 0;
    let grandTicketChild = 0;
    let grandTaxiEst = 0;
    let grandRoadKm = 0;
    let totalAlertsCount = 0;

    const daysResult = daysMeta.map((meta) => {
      const d = meta.day;
      const spots = dayBuckets[d] || [];
      const startPoint = d === 1 ? hsrStation : hotel;
      const endPoint = d === 4 ? hsrStation : hotel;

      const availableHours =
        d === 1
          ? Math.max(1.5, Number(((20.5 * 60 - arriveMins - 45) / 60).toFixed(1)))
          : d === 4
          ? Math.max(1.5, Number(((departMins - 9.5 * 60 - 45) / 60).toFixed(1)))
          : 8.0;

      let cursorMins = d === 1 ? arriveMins + 25 : 9 * 60 + 30;
      let dayRoadKm = 0;
      let dayTaxiEst = 0;
      let dayTicketTotal = 0;
      let dayPlayHours = 0;

      const items = [];
      const alerts = [];
      const tips = [];

      let prevPt = startPoint;

      spots.forEach((spot, idx) => {
        const legFromPrev = estimateLeg(prevPt, spot);
        dayRoadKm += legFromPrev.roadKm;
        dayTaxiEst += legFromPrev.taxiCost;

        cursorMins += legFromPrev.minutes;

        // 針對強時段景點標示自然到達時間，若明顯太早/太晚則觸發防呆提醒
        const rawArrivalMins = cursorMins;
        if (spot.bestTimeSlot === "sunset" && cursorMins < 15 * 60 + 15) {
          cursorMins = 15 * 60 + 30;
        }
        if (spot.bestTimeSlot === "evening" && cursorMins < 17 * 60 + 15) {
          cursorMins = 17 * 60 + 30;
        }

        const startClock = formatMinutesToClock(cursorMins);
        const endMins = cursorMins + spot.durationHours * 60;
        const endClock = formatMinutesToClock(endMins);

        const spotWarnings = [];

        // 防呆 1：休館日檢查
        if (spot.openDays && !spot.openDays.includes(meta.weekdayNum)) {
          const msg = `${spot.name} 週${meta.weekday}可能休館`;
          spotWarnings.push(msg);
          const altDay = findLightestDay(dayBuckets, d, false);
          alerts.push({
            severity: "error",
            title: `休館日衝突：${spot.name}`,
            detail: `週${meta.weekday}可能未營業，建議調整至其他天造訪。`,
            fixAction: { type: "move_day", label: `改移至 Day ${altDay}`, spotId: spot.id, fromDay: d, toDay: altDay }
          });
        }

        // 防呆 2：Day 4 排入夜市或夕陽點
        if (d === 4 && (spot.bestTimeSlot === "evening" || spot.bestTimeSlot === "sunset")) {
          const msg = `${spot.name} 適合傍晚／晚上，排在回程日會來不及`;
          spotWarnings.push(msg);
          const altDay = findLightestDay(dayBuckets, 4, true);
          alerts.push({
            severity: "error",
            title: `時段不合：${spot.name} 不適合排在 Day 4 回程日`,
            detail: `這處景點主要在傍晚或夜間最精彩，建議改排到 Day ${altDay}。`,
            fixAction: { type: "move_day", label: `一鍵移至 Day ${altDay}`, spotId: spot.id, fromDay: 4, toDay: altDay }
          });
        }

        // 防呆 3：早市（第二市場）排太晚
        if (spot.id === "second-market" && rawArrivalMins >= 13 * 60 + 45) {
          const msg = `第二市場熱門小吃多於 14:00 前售完`;
          spotWarnings.push(msg);
          alerts.push({
            severity: "warning",
            title: `營業時間提醒：臺中第二市場排在 ${startClock} 太晚囉`,
            detail: `山河魯肉飯、菜頭粿等名攤多在下午 2 點前收攤，建議調到當日第 1 站或改排上午！`,
            fixAction: { type: "move_first", label: "調到本日第 1 站", day: d, spotId: spot.id }
          });
        }

        // 防呆 4：夜市排在白天前面後面又接其他白天點
        if (spot.bestTimeSlot === "evening" && idx < spots.length - 1) {
          const msg = `夜市建議排在本日最後一站`;
          spotWarnings.push(msg);
          alerts.push({
            severity: "warning",
            title: `順序不順：${spot.name} 排在中間時段`,
            detail: `夜市建議放在當天最後一站，逛完直接回飯店最順暢。`,
            fixAction: { type: "optimize_day", label: "一鍵重排本日最順順序", day: d }
          });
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

      const legToEnd = spots.length > 0 ? estimateLeg(prevPt, endPoint) : null;
      if (legToEnd) {
        dayRoadKm += legToEnd.roadKm;
        dayTaxiEst += legToEnd.taxiCost;
      }

      // 防呆 5：Day 4 趕不上高鐵風險
      if (d === 4 && items.length > 0) {
        const reachHsrMins = cursorMins + (legToEnd ? legToEnd.minutes : 20);
        const bufferBeforeTrain = departMins - reachHsrMins;
        if (bufferBeforeTrain < 25) {
          const lastItem = items[items.length - 1];
          const altDay = findLightestDay(dayBuckets, 4, true);
          alerts.push({
            severity: "error",
            title: `趕車風險！預計 ${formatMinutesToClock(reachHsrMins)} 才到高鐵站（發車 ${departTimeStr}）`,
            detail: `距離高鐵發車緩衝不足 25 分鐘，帶小孩＋行李會非常趕。建議移走「${lastItem.spot.name}」或改選更晚的回程班次。`,
            fixAction: {
              type: "move_day",
              label: `把「${lastItem.spot.name}」移至 Day ${altDay}`,
              spotId: lastItem.spot.id,
              fromDay: 4,
              toDay: altDay
            }
          });
        }
      }

      // 防呆 6：單日塞太多超時／體力超載
      if (dayPlayHours > availableHours + 0.6 && spots.length >= 2) {
        const lastItem = items[items.length - 1];
        const altDay = findLightestDay(dayBuckets, d, lastItem.spot.bestTimeSlot === "evening" || lastItem.spot.bestTimeSlot === "sunset");
        alerts.push({
          severity: "warning",
          title: `行程偏滿：本日已排 ${dayPlayHours.toFixed(1)} 小時（建議上限約 ${availableHours} 小時）`,
          detail: `帶國小學童加上吃飯與移動可能會太累，建議減少 1 站或把「${lastItem.spot.name}」改放到較空閒的 Day ${altDay}。`,
          fixAction: {
            type: "move_day",
            label: `將最後一站移至 Day ${altDay}`,
            spotId: lastItem.spot.id,
            fromDay: d,
            toDay: altDay
          }
        });
      }

      // 防呆 7：跨區拉車距離過長（同日景點兩點間超過 9.5km 或跨 3 個生活圈）
      const distinctZones = [...new Set(spots.map(getZoneBucket))];
      let maxJumpLeg = null;
      for (let i = 1; i < items.length; i++) {
        if (items[i].legFromPrev.roadKm >= 9.5) {
          if (!maxJumpLeg || items[i].legFromPrev.roadKm > maxJumpLeg.legFromPrev.roadKm) {
            maxJumpLeg = items[i];
          }
        }
      }
      if (maxJumpLeg) {
        const altDay = findLightestDay(dayBuckets, d, maxJumpLeg.spot.bestTimeSlot === "evening" || maxJumpLeg.spot.bestTimeSlot === "sunset");
        alerts.push({
          severity: "warning",
          title: `跨區拉車較遠：前往「${maxJumpLeg.spot.name}」單段約 ${maxJumpLeg.legFromPrev.roadKm} km`,
          detail: `搭車時間較長（約 ${maxJumpLeg.legFromPrev.minutes} 分鐘），建議優先挑選同生活圈景點，或將此站改排至 Day ${altDay}。`,
          fixAction: {
            type: "move_day",
            label: `移至 Day ${altDay} 減少拉車`,
            spotId: maxJumpLeg.spot.id,
            fromDay: d,
            toDay: altDay
          }
        });
      } else if (distinctZones.length >= 3) {
        alerts.push({
          severity: "warning",
          title: `本日橫跨 ${distinctZones.length} 個不同生活圈`,
          detail: `跨區移動較多，建議點擊下方重排最順順序，或盡量集中在 1–2 個相鄰生活圈玩起來最輕鬆。`,
          fixAction: { type: "optimize_day", label: "一鍵重排本日最順順序", day: d }
        });
      }

      // 路線白話建議
      const areas = [...new Set(spots.map((s) => s.area))];
      if (spots.length === 0) {
        tips.push("目前還是空白頁，先從左上方挑一個生活圈開始加入景點吧！");
      } else {
        if (distinctZones.length === 1) {
          tips.push(`本日全部集中在同一生活圈（${areas.join("、")}），搭車時間極短、步調超愜意！`);
        } else {
          tips.push(`本日路線：${areas.join(" ➔ ")}，共約 ${dayRoadKm.toFixed(1)} km（市區計程車上限約 $${dayTaxiEst}）。`);
        }
        const ids = spots.map((s) => s.id);
        if (ids.includes("green-museumbrary") && ids.includes("central-park")) {
          tips.push("臺中綠美圖與中央公園步行相連，安排在一起最完美！");
        }
        if (ids.includes("gaomei")) {
          tips.push("1 月底高美濕地日落約 17:40，記得準備防風保暖外套與帽子。");
        }
      }

      let pace = { label: "空白待挑選", level: "empty" };
      if (spots.length > 0) {
        if (alerts.some((a) => a.severity === "error")) {
          pace = { label: "有衝突需調整", level: "error" };
        } else if (dayPlayHours > availableHours + 0.6) {
          pace = { label: "偏緊湊", level: "busy" };
        } else if (dayPlayHours >= availableHours * 0.55) {
          pace = { label: "充實剛好", level: "good" };
        } else {
          pace = { label: "輕鬆悠閒", level: "easy" };
        }
      }

      grandRoadKm += dayRoadKm;
      grandTaxiEst += dayTaxiEst;
      totalAlertsCount += alerts.length;

      return {
        ...meta,
        startPoint,
        endPoint,
        availableHours,
        items,
        legToEnd,
        dayRoadKm: Number(dayRoadKm.toFixed(1)),
        dayTaxiEst,
        dayTicketTotal,
        dayPlayHours: Number(dayPlayHours.toFixed(1)),
        pace,
        alerts,
        tips
      };
    });

    return {
      days: daysResult,
      summary: {
        totalSpots: daysResult.reduce((a, d) => a + d.items.length, 0),
        totalRoadKm: Number(grandRoadKm.toFixed(1)),
        totalTicketFamily: grandTicketAdult * 2 + grandTicketChild,
        totalTaxiEst: grandTaxiEst,
        totalAlertsCount
      }
    };
  }

  return {
    haversineKm,
    getZoneBucket,
    estimateLeg,
    optimizeDayOrder,
    buildItineraryDetails
  };
})();

(function () {
  "use strict";

  var R = document.getElementById("hpi");
  var DATA = window.HPI_DATA;
  if (!R || !DATA) return;

  function $(id) {
    return R.querySelector("#" + id);
  }

  var els = {
    cityBtn: $("cityBtn"),
    cityLabel: $("cityLabel"),
    sT: $("sT"),
    sS: $("sS"),
    tt: $("tt"),
    ts: $("ts"),
    quoteBar: $("quoteBar"),
    bx: $("bx"),
    svAxis: $("svAxis"),
    chartScroll: $("chartScroll"),
    sv: $("sv"),
    chartStatus: $("chartStatus"),
    cityModal: $("cityModal"),
    pickerBackdrop: $("pickerBackdrop"),
    pickerClose: $("pickerClose"),
    regionTabs: $("regionTabs"),
    tabDomestic: $("tabDomestic"),
    tabOverseas: $("tabOverseas"),
    citySearch: $("citySearch"),
    citySearchClear: $("citySearchClear"),
    pickerMeta: $("pickerMeta"),
    cityList: $("cityList")
  };

  var ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
  var OFFSET = DATA.offset;
  var PERIODS = DATA.periods || [];
  var NUM_PERIODS = PERIODS.length;
  var CITIES = DATA.cities;
  var DWELLINGS = DATA.dwellings;
  var AREAS = DATA.areas;
  var PACKED = DATA.packed;

  var state = {
    cityIdx: 0,
    dwellingIdx: 0,
    areaIdx: 0
  };

  var activeRegionTab = "d";
  var lastFrequency = "m";
  var drawTimer = 0;
  var zoomSlotW = null;
  var chartLayout = null;
  var lockedIdx = null;
  var lastTouchAt = 0;

  function decodeVal(cityIdx, dwellingIdx, areaIdx, periodIdx) {
    var slot = (((cityIdx * 2 + dwellingIdx) * 4 + areaIdx) * NUM_PERIODS + periodIdx) * 2;
    var c1 = PACKED.charAt(slot);
    var c2 = PACKED.charAt(slot + 1);
    if (!c1 || !c2 || c1 === "_" || c2 === "_") return null;
    var code = ALPHABET.indexOf(c1) * 36 + ALPHABET.indexOf(c2);
    if (code < 0) return null;
    return (code + OFFSET) / 10;
  }

  function buildPoints(cityIdx, dwellingIdx, areaIdx) {
    var city = CITIES[cityIdx];
    var points = [];
    var i;
    if (city && city.r === "o") {
      var rawPts = city.pts || [];
      for (i = 0; i < rawPts.length; i += 1) {
        points.push({ label: rawPts[i][0], mom: rawPts[i][1] });
      }
      return points;
    }
    for (i = 0; i < NUM_PERIODS; i += 1) {
      var v = decodeVal(cityIdx, dwellingIdx, areaIdx, i);
      if (v === null || v === undefined) continue;
      points.push({ label: PERIODS[i], mom: v });
    }
    return points;
  }

  function syncFilterControls() {
    var city = CITIES[state.cityIdx];
    var isOverseas = Boolean(city && city.r === "o");
    var i;
    if (isOverseas) {
      var dwText = (city && city.idx) || "综合住宅";
      els.sT.innerHTML = '<option value="0">' + escapeHtml(dwText) + "</option>";
      els.sT.value = "0";
      els.sT.disabled = true;

      els.sS.innerHTML = '<option value="0">不限面积</option>';
      els.sS.value = "0";
      els.sS.disabled = true;
    } else {
      var dwHtml = "";
      for (i = 0; i < DWELLINGS.length; i += 1) {
        dwHtml += '<option value="' + i + '">' + escapeHtml(DWELLINGS[i].short) + "</option>";
      }
      els.sT.innerHTML = dwHtml;
      els.sT.value = String(state.dwellingIdx);
      els.sT.disabled = false;

      var arHtml = "";
      for (i = 0; i < AREAS.length; i += 1) {
        arHtml += '<option value="' + i + '">' + escapeHtml(AREAS[i].optionLabel) + "</option>";
      }
      els.sS.innerHTML = arHtml;
      els.sS.value = String(state.areaIdx);
      els.sS.disabled = false;
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getClientVersion(buildVersion) {
    return Math.floor((Number(buildVersion) || 0) / 1000);
  }

  function readBuildVersionSync() {
    var xhs = window.xhs;
    var lo = xhs && xhs.launchOptions;
    var env = lo && lo.miniToolEnv;
    return Number(env && env.buildVersion) || 0;
  }

  async function applyContainerWindowLayout() {
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    if (h > 0) {
      R.style.setProperty("--app-height", h + "px");
    }

    var xhs = window.xhs;
    var miniTool = xhs && xhs.miniTool;
    if (!miniTool || typeof miniTool.getWindowInfo !== "function") return;

    var bv = readBuildVersionSync();
    if (!bv && typeof miniTool.getLaunchOptions === "function") {
      try {
        var lo = await miniTool.getLaunchOptions();
        bv = Number(lo && lo.miniToolEnv && lo.miniToolEnv.buildVersion) || 0;
      } catch (e) {
        bv = 0;
      }
    }
    if (bv && getClientVersion(bv) < 9490) return;

    try {
      var info = await miniTool.getWindowInfo();
      if (!info) return;
      if (info.windowHeight && info.windowHeight > 0) {
        R.style.setProperty("--app-height", Math.floor(info.windowHeight) + "px");
      }
      var topInset = (info.safeArea && typeof info.safeArea.top === "number") ? info.safeArea.top : 0;
      var mb = info.menuButtons;
      if (mb) {
        if (mb.capsule && typeof mb.capsule.bottom === "number" && mb.capsule.bottom > topInset) {
          topInset = mb.capsule.bottom;
        } else {
          var keys = ["back", "me", "share"];
          var k;
          for (k = 0; k < keys.length; k += 1) {
            var btn = mb[keys[k]];
            if (btn && typeof btn.bottom === "number" && btn.bottom > topInset) {
              topInset = btn.bottom;
            }
          }
        }
      }
      if (topInset > 0) {
        R.style.setProperty("--content-top", Math.ceil(topInset) + "px");
      }
      scheduleDraw(false);
    } catch (err) {
      // Ignore on unsupported clients; CSS safe-area fallback remains active
    }
  }

  function updateHeader() {
    var city = CITIES[state.cityIdx];
    var dw = DWELLINGS[state.dwellingIdx];
    var ar = AREAS[state.areaIdx];
    els.cityLabel.textContent = city.n;
    if (city.r === "o") {
      var idxShort = city.idx || "综合住宅";
      var suffix = idxShort.indexOf("指数") !== -1 ? idxShort : (idxShort + "价格指数");
      els.tt.textContent = city.n + " · " + suffix;
      if (els.ts) {
        var freqLabel = city.f === "q" ? "各季环比" : "各月环比";
        var srcLabel = city.src || city.srcs || "";
        els.ts.textContent = srcLabel ? (srcLabel + " · " + freqLabel) : freqLabel;
      }
    } else {
      els.tt.textContent = city.n + " · " + dw.short + "价格指数";
      if (els.ts) els.ts.textContent = ar.label + " · 各月环比";
    }
  }

  function momDelta(v) {
    if (v === null || v === undefined) return null;
    var delta = Number((v - 100).toFixed(1));
    if (Math.abs(delta) < 0.05) return 0;
    return delta;
  }

  function formatAxisPct(v) {
    if (Math.abs(v) < 0.0005) return "0.0%";
    return (v > 0 ? "+" : "") + v.toFixed(1) + "%";
  }

  function formatAxisCompact(v) {
    if (Math.abs(v) < 0.0005) return "0%";
    var sign = v > 0 ? "+" : "";
    var num = Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(1);
    return sign + num + "%";
  }

  function buildBaseLevels(points) {
    var levels = [];
    var level = 100;
    for (var i = 0; i < points.length; i += 1) {
      var pt = points[i];
      var openLevel = level;
      var closeLevel = level * pt.mom / 100;
      levels.push({
        label: pt.label,
        openLevel: openLevel,
        closeLevel: closeLevel,
        delta: momDelta(pt.mom)
      });
      level = closeLevel;
    }
    return levels;
  }

  function buildRelativeCandles(levels, baseIdx) {
    var baseLevel = levels[baseIdx].openLevel;
    var candles = [];
    for (var i = 0; i < levels.length; i += 1) {
      var item = levels[i];
      candles.push({
        label: item.label,
        openPct: (item.openLevel / baseLevel - 1) * 100,
        closePct: (item.closeLevel / baseLevel - 1) * 100,
        delta: item.delta
      });
    }
    return candles;
  }

  function computeYAxisRange(candles, startIdx, endIdx) {
    var minPct = 0;
    var maxPct = 0;
    var maxAbs = 0;
    for (var i = startIdx; i <= endIdx; i += 1) {
      var o = candles[i].openPct;
      var c = candles[i].closePct;
      if (o < minPct) minPct = o;
      if (c < minPct) minPct = c;
      if (o > maxPct) maxPct = o;
      if (c > maxPct) maxPct = c;
      var absVal = Math.max(Math.abs(o), Math.abs(c));
      if (absVal > maxAbs) maxAbs = absVal;
    }
    if (maxAbs <= 15) {
      var bound = maxAbs <= 5 ? 5 : (maxAbs <= 10 ? 10 : 15);
      return { lo: -bound, hi: bound, sp: bound <= 5 ? 2.5 : 5 };
    }
    var rawSpan = Math.max(15, maxPct - minPct);
    var steps = [5, 10, 20, 25, 50, 100];
    var sp = 100;
    for (var si = 0; si < steps.length; si += 1) {
      if (rawSpan / steps[si] <= 6) {
        sp = steps[si];
        break;
      }
    }
    var lo = Math.floor(minPct / sp) * sp;
    var hi = Math.ceil(maxPct / sp) * sp;
    if (lo === hi) hi = lo + sp;
    return { lo: lo, hi: hi, sp: sp };
  }

  function scrollToLatest() {
    if (!els.chartScroll) return;
    els.chartScroll.scrollLeft = Math.max(0, els.chartScroll.scrollWidth - els.chartScroll.clientWidth);
  }

  function clamp(val, minVal, maxVal) {
    return Math.max(minVal, Math.min(maxVal, val));
  }

  function getSlotMetrics(viewW, n) {
    var padX = 10;
    var count = Math.max(1, n);
    var fitSlotW = Math.max(2, (viewW - padX * 2) / count);
    var minSlotW = Math.min(4, fitSlotW);
    var defaultSlotW = Math.max(22, Math.min(36, Math.floor((viewW - padX * 2) / 11)));
    var maxSlotW = 54;
    var rawSlotW = zoomSlotW === null ? defaultSlotW : zoomSlotW;
    return {
      padX: padX,
      fitSlotW: fitSlotW,
      minSlotW: minSlotW,
      defaultSlotW: defaultSlotW,
      maxSlotW: maxSlotW,
      slotW: clamp(rawSlotW, minSlotW, maxSlotW)
    };
  }

  function getVisibleWindow(scrollLeft, viewW, padX, slotW, n) {
    var baseIdx = clamp(Math.ceil((scrollLeft - padX) / slotW - 0.5), 0, n - 1);
    var endIdx = clamp(Math.floor((scrollLeft + viewW - padX) / slotW - 0.5), baseIdx, n - 1);
    var drawStart = clamp(Math.floor((scrollLeft - padX) / slotW), 0, n - 1);
    var drawEnd = clamp(Math.ceil((scrollLeft + viewW - padX) / slotW) - 1, baseIdx, n - 1);
    return { baseIdx: baseIdx, endIdx: endIdx, drawStart: drawStart, drawEnd: drawEnd };
  }

  function formatDeltaHtml(val, prefix) {
    var delta = Number((val || 0).toFixed(1));
    if (Math.abs(delta) < 0.05) delta = 0;
    var cls = delta > 0
      ? "text-red-600 dark:text-red-400"
      : (delta < 0 ? "text-green-600 dark:text-green-400" : "text-slate-600 dark:text-slate-300");
    return '<span>' + prefix + ' <strong class="font-bold ' + cls + '">' + formatAxisPct(delta) + "</strong></span>";
  }

  function updateQuoteBar(candle, baseLabel) {
    if (!els.quoteBar) return;
    if (!candle) {
      els.quoteBar.textContent = "--";
      return;
    }
    var city = CITIES[state.cityIdx];
    var momPrefix = (city && city.f === "q") ? "季环比" : "环比";
    els.quoteBar.innerHTML =
      '<span class="font-bold text-slate-800 dark:text-slate-100 mr-2.5">' + escapeHtml(candle.label) + "</span>" +
      formatDeltaHtml(candle.delta, momPrefix) +
      '<span class="ml-2.5">' + formatDeltaHtml(candle.closePct, "较" + escapeHtml(baseLabel)) + "</span>";
  }

  function updateCrosshair(idx) {
    if (!chartLayout || !chartLayout.candles.length) return;
    var candles = chartLayout.candles;
    var layer = els.sv.querySelector("#crosshairLayer");
    var axisCursor = els.svAxis.querySelector("#axisCursorLayer");
    if (idx === null || idx === undefined || idx < 0 || idx >= candles.length) {
      if (layer) layer.style.display = "none";
      if (axisCursor) axisCursor.style.display = "none";
      updateQuoteBar(candles[chartLayout.endIdx], candles[chartLayout.baseIdx].label);
      return;
    }

    var c = candles[idx];
    var cx = chartLayout.padX + chartLayout.slotW * (idx + 0.5);
    var cy = chartLayout.pt + chartLayout.ih * (1 - (c.closePct - chartLayout.lo) / (chartLayout.hi - chartLayout.lo));
    var dotColor = c.delta > 0 ? chartLayout.upColor : (c.delta < 0 ? chartLayout.downColor : chartLayout.subColor);
    var tagW = 52;
    var tagX = clamp(cx - tagW / 2, 2, chartLayout.chartW - tagW - 2);
    var tagY = chartLayout.H - chartLayout.pb + 2;

    if (layer) {
      layer.style.display = "block";
      layer.innerHTML =
        '<line x1="' + cx.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y1="' + chartLayout.pt + '" y2="' + (chartLayout.H - chartLayout.pb) + '" stroke="' + chartLayout.subColor + '" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.75"/>' +
        '<line x1="0" x2="' + chartLayout.chartW + '" y1="' + cy.toFixed(1) + '" y2="' + cy.toFixed(1) + '" stroke="' + chartLayout.subColor + '" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.75"/>' +
        '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.2" fill="' + dotColor + '" stroke="' + chartLayout.cardColor + '" stroke-width="1.5"/>' +
        '<rect x="' + tagX.toFixed(1) + '" y="' + tagY + '" width="' + tagW + '" height="16" rx="2" fill="' + chartLayout.subColor + '"/>' +
        '<text x="' + (tagX + tagW / 2).toFixed(1) + '" y="' + (tagY + 11.5) + '" font-size="10" font-weight="700" text-anchor="middle" fill="' + chartLayout.cardColor + '">' + c.label + "</text>";
    }
    if (axisCursor) {
      var pillY = clamp(cy - 8, chartLayout.pt - 6, chartLayout.H - chartLayout.pb - 10);
      axisCursor.style.display = "block";
      axisCursor.innerHTML =
        '<rect x="3" y="' + pillY.toFixed(1) + '" width="46" height="16" rx="2" fill="' + chartLayout.subColor + '"/>' +
        '<text x="26" y="' + (pillY + 11.2).toFixed(1) + '" font-size="9.5" font-weight="700" text-anchor="middle" fill="' + chartLayout.cardColor + '">' + formatAxisPct(c.closePct) + "</text>";
    }
    updateQuoteBar(c, candles[chartLayout.baseIdx].label);
  }

  function clearChart(statusText) {
    chartLayout = null;
    lockedIdx = null;
    els.svAxis.style.display = "none";
    els.chartScroll.style.display = "none";
    els.svAxis.innerHTML = "";
    els.sv.innerHTML = "";
    els.chartStatus.textContent = statusText || "暂无该条件下的趋势数据";
    els.chartStatus.hidden = false;
    updateQuoteBar(null, "");
  }

  function drawChart(resetScroll) {
    var points = buildPoints(state.cityIdx, state.dwellingIdx, state.areaIdx);
    if (!points.length) {
      clearChart("暂无该条件下的趋势数据");
      return;
    }

    var levels = buildBaseLevels(points);
    els.chartStatus.hidden = true;
    els.svAxis.style.display = "block";
    els.chartScroll.style.display = "block";

    var boxW = els.bx.clientWidth;
    var H = els.bx.clientHeight;
    var axisW = els.svAxis.clientWidth || 52;
    var viewW = els.chartScroll.clientWidth || Math.max(0, boxW - axisW);
    if (!boxW || !H || viewW <= 30) return;

    var cs = getComputedStyle(R);
    var col = function (name) { return cs.getPropertyValue(name).trim(); };
    var upColor = "#E53935";
    var downColor = "#16A34A";
    var subColor = col("--sub");
    var lineColor = col("--line");
    var cardColor = col("--card");

    var n = levels.length;
    var metrics = getSlotMetrics(viewW, n);
    var padX = metrics.padX;
    var slotW = metrics.slotW;
    var chartW = Math.max(viewW, n * slotW + padX * 2);

    var targetScrollLeft = resetScroll ? Math.max(0, chartW - viewW) : els.chartScroll.scrollLeft;
    var win = getVisibleWindow(targetScrollLeft, viewW, padX, slotW, n);
    var candles = buildRelativeCandles(levels, win.baseIdx);
    var yRange = computeYAxisRange(candles, win.drawStart, win.drawEnd);
    var lo = yRange.lo;
    var hi = yRange.hi;
    var sp = yRange.sp;

    var pt = 22;
    var pb = 24;
    var ih = H - pt - pb;
    if (ih <= 30) return;

    els.svAxis.setAttribute("viewBox", "0 0 " + axisW + " " + H);
    els.sv.setAttribute("viewBox", "0 0 " + chartW + " " + H);
    els.sv.style.width = chartW + "px";
    els.sv.style.height = H + "px";

    function Y(v) {
      return pt + ih * (1 - (v - lo) / (hi - lo));
    }

    var axisSvg = '<line x1="0.5" x2="0.5" y1="' + pt + '" y2="' + (H - pb) + '" stroke="' + lineColor + '"/>';
    var svg = "";
    for (var gv = lo; gv <= hi + 1e-9; gv += sp) {
      var gy = Y(gv);
      var isZero = Math.abs(gv) < 1e-9;
      axisSvg +=
        '<line x1="0" x2="4" y1="' + gy + '" y2="' + gy + '" stroke="' + (isZero ? subColor : lineColor) + '"/>' +
        '<text x="7" y="' + (gy + 3.5) + '" font-size="10.5" font-weight="' + (isZero ? "700" : "400") + '" text-anchor="start" fill="' + subColor + '">' + formatAxisCompact(gv) + "</text>";
      svg +=
        '<line x1="0" x2="' + chartW + '" y1="' + gy + '" y2="' + gy + '" stroke="' + (isZero ? subColor : lineColor) + '"' +
        (isZero ? ' stroke-dasharray="4 3" stroke-opacity="0.7"' : ' stroke-opacity="0.75"') + "/>";
    }

    svg += '<line x1="0" x2="' + chartW + '" y1="' + (H - pb) + '" y2="' + (H - pb) + '" stroke="' + lineColor + '"/>';

    var xStep = Math.max(1, Math.ceil(64 / slotW));
    candles.forEach(function (c, idx) {
      if ((n - 1 - idx) % xStep !== 0) return;
      var gx = padX + slotW * (idx + 0.5);
      svg +=
        '<line x1="' + gx.toFixed(1) + '" x2="' + gx.toFixed(1) + '" y1="' + pt + '" y2="' + (H - pb) + '" stroke="' + lineColor + '" stroke-opacity="0.55"/>' +
        '<line x1="' + gx.toFixed(1) + '" x2="' + gx.toFixed(1) + '" y1="' + (H - pb) + '" y2="' + (H - pb + 4) + '" stroke="' + subColor + '" stroke-opacity="0.6"/>' +
        '<text x="' + gx.toFixed(1) + '" y="' + (H - 7) + '" font-size="10" text-anchor="middle" fill="' + subColor + '">' + c.label + "</text>";
    });

    var bodyW = Math.max(1.4, Math.min(24, slotW * 0.6));
    var thinCandle = bodyW < 4.5;
    var strokeW = thinCandle ? 0.6 : (bodyW <= 8 ? 1.1 : 1.4);
    var radius = bodyW <= 8 ? 0 : 0.8;

    var peakIdx = win.baseIdx;
    var troughIdx = win.baseIdx;
    var peakVal = -Infinity;
    var troughVal = Infinity;

    candles.forEach(function (c, idx) {
      if (idx >= win.baseIdx && idx <= win.endIdx) {
        var highPct = Math.max(c.openPct, c.closePct);
        var lowPct = Math.min(c.openPct, c.closePct);
        if (highPct > peakVal) { peakVal = highPct; peakIdx = idx; }
        if (lowPct < troughVal) { troughVal = lowPct; troughIdx = idx; }
      }

      var cx = padX + slotW * (idx + 0.5);
      var yo = Y(c.openPct);
      var yc = Y(c.closePct);
      var top = Math.min(yo, yc);
      var bottom = Math.max(yo, yc);
      var h = Math.max(1.5, bottom - top);
      var isUp = c.delta > 0;
      var isDown = c.delta < 0;
      if (isUp) {
        svg += '<rect x="' + (cx - bodyW / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bodyW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + radius + '" fill="' + (thinCandle ? upColor : cardColor) + '" stroke="' + upColor + '" stroke-width="' + strokeW + '"/>';
      } else if (isDown) {
        svg += '<rect x="' + (cx - bodyW / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bodyW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + radius + '" fill="' + downColor + '" stroke="' + downColor + '" stroke-width="' + Math.min(strokeW, 1.2) + '"/>';
      } else {
        var ym = Y(c.closePct);
        svg += '<line x1="' + (cx - bodyW / 2).toFixed(1) + '" x2="' + (cx + bodyW / 2).toFixed(1) + '" y1="' + ym.toFixed(1) + '" y2="' + ym.toFixed(1) + '" stroke="' + subColor + '" stroke-width="1.6"/>';
      }
    });

    if (win.endIdx === n - 1) {
      var lastCandle = candles[n - 1];
      var lastCy = Y(lastCandle.closePct);
      var lastColor = lastCandle.delta > 0 ? upColor : (lastCandle.delta < 0 ? downColor : subColor);
      svg += '<line x1="' + (padX + slotW * (n - 0.5)).toFixed(1) + '" x2="' + chartW + '" y1="' + lastCy.toFixed(1) + '" y2="' + lastCy.toFixed(1) + '" stroke="' + lastColor + '" stroke-width="1" stroke-dasharray="2 2" stroke-opacity="0.75"/>';
      var lastPillY = clamp(lastCy - 8, pt - 6, H - pb - 10);
      axisSvg +=
        '<rect x="3" y="' + lastPillY.toFixed(1) + '" width="46" height="16" rx="2" fill="' + lastColor + '"/>' +
        '<text x="26" y="' + (lastPillY + 11.2).toFixed(1) + '" font-size="9.5" font-weight="700" text-anchor="middle" fill="#FFFFFF">' + formatAxisPct(lastCandle.closePct) + "</text>";
    }

    if (win.endIdx > win.baseIdx) {
      function renderExtremum(idx, val, isPeak) {
        var ecx = padX + slotW * (idx + 0.5);
        var ey = Y(val);
        var anchor = ecx < targetScrollLeft + 44 ? "start" : (ecx > targetScrollLeft + viewW - 44 ? "end" : "middle");
        var ex = anchor === "start" ? Math.max(4, ecx - 2) : (anchor === "end" ? Math.min(chartW - 4, ecx + 2) : ecx);
        var ly = isPeak ? Math.max(12, ey - 5) : Math.min(H - pb - 4, ey + 11);
        var colExt = val > 0 ? upColor : (val < 0 ? downColor : subColor);
        svg +=
          '<text x="' + ex.toFixed(1) + '" y="' + ly.toFixed(1) + '" font-size="10" font-weight="700" text-anchor="' + anchor + '" fill="' + colExt + '" stroke="' + cardColor + '" stroke-width="3" stroke-linejoin="round" paint-order="stroke">' +
          formatAxisPct(val) + "</text>";
      }
      renderExtremum(peakIdx, peakVal, true);
      if (troughIdx !== peakIdx) {
        renderExtremum(troughIdx, troughVal, false);
      }
    }

    svg += '<g id="crosshairLayer" style="display:none; pointer-events:none"></g>';
    axisSvg += '<g id="axisCursorLayer" style="display:none; pointer-events:none"></g>';

    els.svAxis.innerHTML = axisSvg;
    els.sv.innerHTML = svg;

    chartLayout = {
      candles: candles,
      baseIdx: win.baseIdx,
      endIdx: win.endIdx,
      viewW: viewW,
      H: H,
      pt: pt,
      pb: pb,
      ih: ih,
      padX: padX,
      slotW: slotW,
      chartW: chartW,
      lo: lo,
      hi: hi,
      subColor: subColor,
      cardColor: cardColor,
      upColor: upColor,
      downColor: downColor
    };

    if (resetScroll) {
      lockedIdx = null;
      els.chartScroll.scrollLeft = targetScrollLeft;
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(function () {
          scrollToLatest();
          syncScrollViewport();
        });
      }
    }
    updateCrosshair(lockedIdx !== null && lockedIdx < n ? lockedIdx : null);
  }

  function syncScrollViewport() {
    if (!chartLayout) return;
    var el = els.chartScroll;
    var viewW = el.clientWidth || chartLayout.viewW;
    var win = getVisibleWindow(el.scrollLeft, viewW, chartLayout.padX, chartLayout.slotW, chartLayout.candles.length);
    if (win.baseIdx !== chartLayout.baseIdx || win.endIdx !== chartLayout.endIdx) {
      drawChart(false);
    }
  }

  function scheduleDraw(resetScroll) {
    if (drawTimer) window.clearTimeout(drawTimer);
    drawTimer = window.setTimeout(function () {
      drawTimer = 0;
      drawChart(Boolean(resetScroll));
    }, 16);
  }

  function applyZoom(nextSlotW, anchorViewportX) {
    if (!chartLayout) return;
    var el = els.chartScroll;
    var n = chartLayout.candles.length;
    var viewW = el.clientWidth || chartLayout.viewW;
    var metrics = getSlotMetrics(viewW, n);
    var targetSlotW = clamp(nextSlotW, metrics.minSlotW, metrics.maxSlotW);
    if (Math.abs(targetSlotW - chartLayout.slotW) < 0.05) return;

    var oldSlotW = chartLayout.slotW;
    var padX = chartLayout.padX;
    var oldScrollLeft = el.scrollLeft;
    var wasAtEnd = oldScrollLeft + viewW >= chartLayout.chartW - 10;

    var anchorX = anchorViewportX;
    if (anchorX === undefined || anchorX === null) {
      anchorX = wasAtEnd
        ? clamp(padX + (n - 0.5) * oldSlotW - oldScrollLeft, 0, viewW)
        : viewW / 2;
    }
    var anchorIdx = (oldScrollLeft + anchorX - padX) / oldSlotW;

    zoomSlotW = targetSlotW;
    drawChart(false);

    if (!chartLayout) return;
    var maxScroll = Math.max(0, chartLayout.chartW - viewW);
    if (wasAtEnd && (anchorViewportX === undefined || anchorViewportX === null)) {
      el.scrollLeft = maxScroll;
    } else {
      var newContentX = chartLayout.padX + anchorIdx * chartLayout.slotW;
      el.scrollLeft = clamp(newContentX - anchorX, 0, maxScroll);
    }
    syncScrollViewport();
  }

  function idxFromClientX(clientX) {
    if (!chartLayout || !els.chartScroll) return null;
    var rect = els.chartScroll.getBoundingClientRect();
    var contentX = clientX - rect.left + els.chartScroll.scrollLeft;
    var raw = Math.floor((contentX - chartLayout.padX) / chartLayout.slotW);
    if (raw < 0 || raw >= chartLayout.candles.length) return null;
    return raw;
  }

  function bindChartInteractions() {
    var el = els.chartScroll;
    if (!el) return;
    var dragging = false;
    var moved = false;
    var startX = 0;
    var startScrollLeft = 0;
    var pinchStartDist = 0;
    var pinchStartSlotW = 0;
    var scrollRaf = 0;

    el.addEventListener("scroll", function () {
      if (scrollRaf) return;
      var raf = window.requestAnimationFrame || function (fn) { return window.setTimeout(fn, 16); };
      scrollRaf = raf(function () {
        scrollRaf = 0;
        syncScrollViewport();
      });
    });

    el.addEventListener("mousedown", function (e) {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startScrollLeft = el.scrollLeft;
      el.classList.add("is-dragging");
      e.preventDefault();
    });

    window.addEventListener("mousemove", function (e) {
      if (!dragging) return;
      var dx = e.clientX - startX;
      if (Math.abs(dx) > 3) {
        moved = true;
        if (lockedIdx !== null) {
          lockedIdx = null;
        }
        updateCrosshair(null);
      }
      el.scrollLeft = startScrollLeft - dx;
    });

    function stopDrag() {
      if (!dragging) return;
      dragging = false;
      el.classList.remove("is-dragging");
    }

    window.addEventListener("mouseup", stopDrag);
    window.addEventListener("blur", stopDrag);

    el.addEventListener("mousemove", function (e) {
      if (dragging || Date.now() - lastTouchAt < 600 || lockedIdx !== null) return;
      updateCrosshair(idxFromClientX(e.clientX));
    });

    el.addEventListener("mouseleave", function () {
      if (lockedIdx === null) {
        updateCrosshair(null);
      }
    });

    el.addEventListener("click", function (e) {
      if (moved) { moved = false; return; }
      var idx = idxFromClientX(e.clientX);
      if (idx === null || lockedIdx === idx) {
        lockedIdx = null;
        updateCrosshair(null);
      } else {
        lockedIdx = idx;
        updateCrosshair(idx);
      }
    });

    el.addEventListener("dblclick", function () {
      zoomSlotW = null;
      drawChart(true);
    });

    el.addEventListener("wheel", function (e) {
      if (!chartLayout) return;
      if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        e.preventDefault();
        var rect = el.getBoundingClientRect();
        var anchorX = clamp(e.clientX - rect.left, 0, rect.width);
        var speed = e.ctrlKey ? 0.01 : 0.0028;
        var factor = Math.exp(-e.deltaY * speed);
        applyZoom(chartLayout.slotW * factor, anchorX);
      }
    }, { passive: false });

    function touchDistance(t1, t2) {
      var dx = t2.clientX - t1.clientX;
      var dy = t2.clientY - t1.clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }

    el.addEventListener("touchstart", function (e) {
      lastTouchAt = Date.now();
      if (e.touches.length === 2 && chartLayout) {
        e.preventDefault();
        pinchStartDist = touchDistance(e.touches[0], e.touches[1]);
        pinchStartSlotW = chartLayout.slotW;
      }
    }, { passive: false });

    el.addEventListener("touchmove", function (e) {
      lastTouchAt = Date.now();
      if (e.touches.length === 2 && pinchStartDist > 0 && chartLayout) {
        e.preventDefault();
        var dist = touchDistance(e.touches[0], e.touches[1]);
        var rect = el.getBoundingClientRect();
        var centerX = clamp((e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left, 0, rect.width);
        applyZoom(pinchStartSlotW * (dist / pinchStartDist), centerX);
      }
    }, { passive: false });

    el.addEventListener("touchend", function (e) {
      lastTouchAt = Date.now();
      if (e.touches.length < 2) {
        pinchStartDist = 0;
      }
    });
  }

  function countByRegion(region) {
    var cnt = 0;
    for (var i = 0; i < CITIES.length; i += 1) {
      if ((CITIES[i].r || "d") === region) cnt += 1;
    }
    return cnt;
  }

  function updateRegionTabs() {
    if (!els.tabDomestic || !els.tabOverseas) return;
    els.tabDomestic.textContent = "国内 (" + countByRegion("d") + ")";
    els.tabOverseas.textContent = "国外 (" + countByRegion("o") + ")";

    var activeTabCls = "flex-1 h-[34px] rounded-lg text-[14px] font-bold bg-white dark:bg-surface-cardDark text-brand-500 dark:text-blue-400 shadow-sm transition-colors cursor-pointer";
    var idleTabCls = "flex-1 h-[34px] rounded-lg text-[14px] font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer";

    var isDom = activeRegionTab === "d";
    els.tabDomestic.className = isDom ? activeTabCls : idleTabCls;
    els.tabDomestic.setAttribute("aria-selected", isDom ? "true" : "false");
    els.tabOverseas.className = !isDom ? activeTabCls : idleTabCls;
    els.tabOverseas.setAttribute("aria-selected", !isDom ? "true" : "false");
  }

  function renderCityList(keyword) {
    var q = String(keyword || "").trim().toLowerCase();
    els.citySearchClear.hidden = q.length === 0;

    var scopedCount = 0;
    var matched = [];
    var i;
    for (i = 0; i < CITIES.length; i += 1) {
      var c = CITIES[i];
      if ((c.r || "d") !== activeRegionTab) continue;
      scopedCount += 1;
      if (!q) {
        matched.push({ idx: i, city: c });
      } else {
        var hay = (c.n + " " + c.p + " " + c.t + " " + c.py + " " + c.ini).toLowerCase();
        if (hay.indexOf(q) !== -1) {
          matched.push({ idx: i, city: c });
        }
      }
    }

    var regionLabel = activeRegionTab === "o" ? "国外" : "国内";
    els.pickerMeta.textContent = q
      ? regionLabel + "找到 " + matched.length + " 个匹配城市"
      : regionLabel + "共 " + scopedCount + " 城";

    if (matched.length === 0) {
      els.cityList.innerHTML = '<div class="py-10 px-3 text-center text-[15px] text-slate-500 dark:text-slate-400">未找到匹配城市，请尝试切换 Tab 或输入城市名/拼音</div>';
      return;
    }

    var html = '<div class="flex flex-wrap">';
    if (activeRegionTab === "o") {
      var ovActiveCls = "w-full min-h-[54px] px-2.5 py-2 rounded-xl border border-brand-500 bg-brand-500 text-white text-left cursor-pointer shadow-control flex flex-col justify-center";
      var ovNormalCls = "w-full min-h-[54px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-left cursor-pointer active:opacity-75 flex flex-col justify-center";
      for (i = 0; i < matched.length; i += 1) {
        var ovItem = matched[i];
        var isAct = ovItem.idx === state.cityIdx;
        var freqText = ovItem.city.f === "q" ? "季度" : "月度";
        var subParts = [];
        if (ovItem.city.p) subParts.push(ovItem.city.p);
        if (ovItem.city.srcs) subParts.push(ovItem.city.srcs);
        subParts.push(freqText);
        var subCls = isAct ? "text-[11px] text-white/80 truncate mt-0.5" : "text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5";
        html +=
          '<div class="w-1/2 p-1">' +
          '<button type="button" class="' + (isAct ? ovActiveCls : ovNormalCls) + '" data-city-idx="' + ovItem.idx + '">' +
          '<span class="text-[15px] font-bold truncate">' + escapeHtml(ovItem.city.n) + "</span>" +
          '<span class="' + subCls + '">' + escapeHtml(subParts.join(" · ")) + "</span>" +
          "</button></div>";
      }
    } else {
      var activeCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-brand-500 bg-brand-500 text-white text-[15px] font-bold text-center truncate cursor-pointer shadow-control";
      var normalCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-[15px] font-medium text-center truncate cursor-pointer active:opacity-75";
      for (i = 0; i < matched.length; i += 1) {
        var item = matched[i];
        var cls = item.idx === state.cityIdx ? activeCls : normalCls;
        html +=
          '<div class="w-1/3 p-1">' +
          '<button type="button" class="' + cls + '" data-city-idx="' + item.idx + '">' +
          escapeHtml(item.city.n) +
          "</button></div>";
      }
    }
    html += "</div>";
    els.cityList.innerHTML = html;
  }

  function openCityModal() {
    var curCity = CITIES[state.cityIdx];
    activeRegionTab = (curCity && curCity.r === "o") ? "o" : "d";
    updateRegionTabs();
    els.cityModal.hidden = false;
    els.cityBtn.setAttribute("aria-expanded", "true");
    els.citySearch.value = "";
    renderCityList("");
    els.cityList.scrollTop = 0;
  }

  function closeCityModal() {
    els.cityModal.hidden = true;
    els.cityBtn.setAttribute("aria-expanded", "false");
    els.citySearch.blur();
  }

  function render() {
    var curCity = CITIES[state.cityIdx];
    var nextFreq = (curCity && curCity.f) || "m";
    if (nextFreq !== lastFrequency) {
      zoomSlotW = null;
      lastFrequency = nextFreq;
    }
    syncFilterControls();
    updateHeader();
    drawChart(true);
  }

  els.cityBtn.addEventListener("click", openCityModal);
  els.pickerClose.addEventListener("click", closeCityModal);
  els.pickerBackdrop.addEventListener("click", closeCityModal);

  if (els.regionTabs) {
    els.regionTabs.addEventListener("click", function (e) {
      var tab = e.target && e.target.closest ? e.target.closest("button[data-region]") : null;
      if (!tab) return;
      var nextRegion = tab.getAttribute("data-region");
      if (nextRegion && nextRegion !== activeRegionTab) {
        activeRegionTab = nextRegion;
        updateRegionTabs();
        renderCityList(els.citySearch.value);
        els.cityList.scrollTop = 0;
      }
    });
  }

  els.citySearch.addEventListener("input", function () {
    renderCityList(els.citySearch.value);
  });

  els.citySearchClear.addEventListener("click", function () {
    els.citySearch.value = "";
    renderCityList("");
    els.citySearch.focus();
  });

  els.cityList.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest("button[data-city-idx]") : null;
    if (!btn) return;
    var nextIdx = Number(btn.getAttribute("data-city-idx"));
    if (!isNaN(nextIdx) && nextIdx >= 0 && nextIdx < CITIES.length) {
      state.cityIdx = nextIdx;
      closeCityModal();
      render();
    }
  });

  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.keyCode === 27) && !els.cityModal.hidden) {
      closeCityModal();
    }
  });

  els.sT.addEventListener("change", function () {
    state.dwellingIdx = Number(els.sT.value) || 0;
    render();
  });

  els.sS.addEventListener("change", function () {
    state.areaIdx = Number(els.sS.value) || 0;
    render();
  });

  if (typeof window.ResizeObserver === "function") {
    new window.ResizeObserver(function () { scheduleDraw(false); }).observe(els.bx);
  }

  function handleViewportResize() {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
    if (h > 0 && els.cityModal.hidden) {
      R.style.setProperty("--app-height", Math.floor(h) + "px");
    }
    scheduleDraw(false);
  }

  window.addEventListener("resize", handleViewportResize);
  if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
    window.visualViewport.addEventListener("resize", handleViewportResize);
  }

  if (typeof window.matchMedia === "function") {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) {
      mq.addEventListener("change", function () { scheduleDraw(false); });
    } else if (mq.addListener) {
      mq.addListener(function () { scheduleDraw(false); });
    }
  }

  bindChartInteractions();
  applyContainerWindowLayout();
  render();
})();

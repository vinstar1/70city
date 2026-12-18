(function () {
  "use strict";

  var R = document.getElementById("hpi");
  if (!R) return;

  function $(id) {
    return R.querySelector("#" + id);
  }

  var API_BASE = (R.dataset.apiBase || window.HPI_API_BASE || "").replace(/\/+$/, "");

  var els = {
    cityBtn: $("cityBtn"),
    cityLabel: $("cityLabel"),
    sT: $("sT"),
    sS: $("sS"),
    err: $("err"),
    errMsg: $("errMsg"),
    retryBtn: $("retryBtn"),
    card: $("card"),
    tt: $("tt"),
    ts: $("ts"),
    quoteBar: $("quoteBar"),
    bx: $("bx"),
    svAxis: $("svAxis"),
    chartScroll: $("chartScroll"),
    sv: $("sv"),
    empty: $("empty"),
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

  var meta = null;
  var selectedCityId = "";
  var activeRegionTab = "domestic";
  var savedDomesticDwelling = "new";
  var savedDomesticArea = "all";
  var lastChartFrequency = "monthly";
  var currentData = null;
  var activeController = null;
  var seriesCache = new Map();
  var zoomSlotW = null;
  var chartLayout = null;
  var lockedIdx = null;
  var lastTouchAt = 0;

  function apiUrl(path, params) {
    var qs = params ? new URLSearchParams(params).toString() : "";
    return API_BASE + path + (qs ? "?" + qs : "");
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setLoading(flag) {
    els.card.classList.toggle("loading", flag);
  }

  function showError(msg) {
    els.errMsg.textContent = msg;
    els.err.hidden = false;
  }

  function hideError() {
    els.err.hidden = true;
  }

  function fillSelect(selectEl, items, getVal, getText) {
    selectEl.innerHTML = "";
    var frag = document.createDocumentFragment();
    items.forEach(function (item) {
      var opt = document.createElement("option");
      opt.value = String(getVal(item));
      opt.textContent = getText(item);
      frag.appendChild(opt);
    });
    selectEl.appendChild(frag);
    selectEl.disabled = false;
  }

  function readInitialParams() {
    var sp = new URLSearchParams(window.location.search);
    return {
      dwelling: sp.get("dwelling") || "",
      area: sp.get("area") || "",
      city: sp.get("city") || "",
      city_id: sp.get("city_id") || "",
      year: sp.get("year") || ""
    };
  }

  function findCityById(id) {
    if (!meta) return null;
    for (var i = 0; i < meta.cities.length; i += 1) {
      if (String(meta.cities[i].city_id) === String(id)) return meta.cities[i];
    }
    return null;
  }

  function syncUrlState(q) {
    if (!window.history || !window.history.replaceState) return;
    var sp = new URLSearchParams();
    var selectedCity = findCityById(q.city_id);
    if (selectedCity) {
      sp.set("city", selectedCity.city_name);
    } else {
      sp.set("city_id", q.city_id);
    }
    if (!selectedCity || selectedCity.supports_filters !== false) {
      sp.set("dwelling", q.dwelling);
      sp.set("area", q.area);
    }
    window.history.replaceState(null, "", window.location.pathname + "?" + sp.toString());
  }

  function syncFilterControls(city) {
    if (!meta) return;
    var isOverseas = Boolean(city && city.supports_filters === false);
    if (isOverseas) {
      if (!els.sT.disabled && els.sT.value && els.sT.value !== "all") {
        savedDomesticDwelling = els.sT.value;
      }
      if (!els.sS.disabled && els.sS.value) {
        savedDomesticArea = els.sS.value;
      }
      var dwellingText = (city && city.index_short) || "综合住宅";
      els.sT.innerHTML = '<option value="all">' + escapeHtml(dwellingText) + "</option>";
      els.sT.value = "all";
      els.sT.disabled = true;

      els.sS.innerHTML = '<option value="all">不限面积</option>';
      els.sS.value = "all";
      els.sS.disabled = true;
    } else {
      fillSelect(els.sT, meta.dwellings, function (d) { return d.code; }, function (d) { return d.short_name; });
      fillSelect(els.sS, meta.areas, function (a) { return a.code; }, function (a) { return a.label; });
      if (meta.dwellings.some(function (d) { return d.code === savedDomesticDwelling; })) {
        els.sT.value = savedDomesticDwelling;
      }
      if (meta.areas.some(function (a) { return a.code === savedDomesticArea; })) {
        els.sS.value = savedDomesticArea;
      }
    }
  }

  function getState() {
    var selectedCity = findCityById(selectedCityId);
    if (selectedCity && selectedCity.supports_filters === false) {
      return {
        city_id: selectedCityId,
        dwelling: "all",
        area: "all"
      };
    }
    return {
      city_id: selectedCityId,
      dwelling: els.sT.value,
      area: els.sS.value
    };
  }

  var MIN_CHART_YEAR = 2020;

  function getTargetYears() {
    var years = (meta && Array.isArray(meta.years) && meta.years.length)
      ? meta.years.slice()
      : [(meta && meta.dataset && meta.dataset.latest_year) || ""];
    return years
      .map(function (y) { return Number(y); })
      .filter(function (y) { return !isNaN(y) && y >= MIN_CHART_YEAR; })
      .sort(function (a, b) { return a - b; });
  }

  function formatYearMonth(year, month) {
    var mm = month < 10 ? "0" + month : String(month);
    return String(year) + "-" + mm;
  }

  function formatYearQuarter(year, quarter) {
    return String(year) + "-Q" + quarter;
  }

  function mergeTimeline(yearPayloads) {
    var sorted = yearPayloads.slice().sort(function (a, b) {
      return a.query.year - b.query.year;
    });
    var latest = sorted[sorted.length - 1];
    var frequency = (latest.series && latest.series.frequency) || (latest.query && latest.query.frequency) || "monthly";
    var isQuarterly = frequency === "quarterly";
    var points = [];
    sorted.forEach(function (payload) {
      var y = payload.query.year;
      var mom = (payload.series && payload.series.mom) || [];
      var count = isQuarterly ? Math.min(4, mom.length) : Math.min(12, mom.length);
      for (var i = 0; i < count; i += 1) {
        var v = mom[i];
        if (v === null || v === undefined) continue;
        points.push({
          year: y,
          month: i + 1,
          label: isQuarterly ? formatYearQuarter(y, i + 1) : formatYearMonth(y, i + 1),
          mom: v
        });
      }
    });
    return {
      query: latest.query,
      frequency: frequency,
      points: points,
      has_mom: points.length > 0
    };
  }

  function renderHeader(data) {
    var q = data.query;
    els.cityLabel.textContent = q.city_name;
    if (q.region === "overseas") {
      var dw = q.dwelling_short || "综合住宅";
      var titleSuffix = dw.indexOf("指数") !== -1 ? dw : (dw + "价格指数");
      els.tt.textContent = q.city_name + " · " + titleSuffix;
      if (els.ts) {
        var freqLabel = q.frequency === "quarterly" ? "各季环比" : "各月环比";
        var sourceLabel = q.source_name || q.source_short || "";
        els.ts.textContent = sourceLabel ? (sourceLabel + " · " + freqLabel) : freqLabel;
      }
    } else {
      els.tt.textContent = q.city_name + " · " + q.dwelling_short + "价格指数";
      if (els.ts) els.ts.textContent = q.area_label + " · 各月环比";
    }
  }

  function momDelta(v) {
    if (v === null || v === undefined) return null;
    var delta = Number((v - 100).toFixed(1));
    if (Math.abs(delta) < 0.05) return 0;
    return delta;
  }

  function formatMomPct(delta) {
    if (delta === null) return "--";
    var sign = delta > 0 ? "+" : "";
    return sign + delta.toFixed(1) + "%";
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
        year: pt.year,
        month: pt.month,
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
        year: item.year,
        month: item.month,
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
    // 小幅波动保持对称 B2 档位（±5% / ±10% / ±15%），长周期大涨跌幅自适应整洁步长避免线过密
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
    var isQuarterly = Boolean(currentData && currentData.frequency === "quarterly");
    var momPrefix = isQuarterly ? "季环比" : "环比";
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

  function clearChart() {
    chartLayout = null;
    lockedIdx = null;
    els.svAxis.style.display = "none";
    els.chartScroll.style.display = "none";
    els.svAxis.innerHTML = "";
    els.sv.innerHTML = "";
    updateQuoteBar(null, "");
  }

  function drawChart(data, resetScroll) {
    if (!data) return;
    var points = data.points || [];
    var hasAny = Boolean(data.has_mom && points.length);
    els.empty.hidden = hasAny;
    if (!hasAny) { clearChart(); return; }

    var levels = buildBaseLevels(points);
    if (!levels.length) {
      els.empty.hidden = false;
      clearChart();
      return;
    }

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

    // 底部 X 轴基线
    svg += '<line x1="0" x2="' + chartW + '" y1="' + (H - pb) + '" y2="' + (H - pb) + '" stroke="' + lineColor + '"/>';

    // 横轴宽间距抽稀（每屏仅 4~6 个刻度）+ 竖向网格 + 短刻度线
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

    // 最新月在视野内时，绘制水平现价虚线 + 右轴现价彩色胶囊标签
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

    // 可视区间最高/最低极值点标注（纯粹股票极值提示）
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
      bound: yRange.hi,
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
    if (!chartLayout || !currentData) return;
    var el = els.chartScroll;
    var viewW = el.clientWidth || chartLayout.viewW;
    var win = getVisibleWindow(el.scrollLeft, viewW, chartLayout.padX, chartLayout.slotW, chartLayout.candles.length);
    if (win.baseIdx !== chartLayout.baseIdx || win.endIdx !== chartLayout.endIdx) {
      drawChart(currentData, false);
    }
  }

  function getRegionCities(region) {
    if (!meta || !Array.isArray(meta.cities)) return [];
    return meta.cities.filter(function (c) {
      return (c.region || "domestic") === region;
    });
  }

  function updateRegionTabs() {
    if (!els.tabDomestic || !els.tabOverseas) return;
    var domCount = getRegionCities("domestic").length;
    var ovCount = getRegionCities("overseas").length;
    els.tabDomestic.textContent = "国内 (" + domCount + ")";
    els.tabOverseas.textContent = "国外 (" + ovCount + ")";

    var activeTabCls = "flex-1 h-[34px] rounded-lg text-[14px] font-bold bg-white dark:bg-surface-cardDark text-brand-500 dark:text-blue-400 shadow-sm transition-colors cursor-pointer";
    var idleTabCls = "flex-1 h-[34px] rounded-lg text-[14px] font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer";

    var isDom = activeRegionTab === "domestic";
    els.tabDomestic.className = isDom ? activeTabCls : idleTabCls;
    els.tabDomestic.setAttribute("aria-selected", isDom ? "true" : "false");
    els.tabOverseas.className = !isDom ? activeTabCls : idleTabCls;
    els.tabOverseas.setAttribute("aria-selected", !isDom ? "true" : "false");
  }

  function renderCityList(keyword) {
    if (!meta) return;
    var q = String(keyword || "").trim().toLowerCase();
    els.citySearchClear.hidden = q.length === 0;

    var scopedCities = getRegionCities(activeRegionTab);
    var matched = scopedCities.filter(function (c) {
      if (!q) return true;
      var hay = [c.city_name, c.country || "", c.province || "", c.tier_label || "", c.pinyin || "", c.initials || ""]
        .join(" ")
        .toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var regionLabel = activeRegionTab === "overseas" ? "国外" : "国内";
    els.pickerMeta.textContent = q
      ? regionLabel + "找到 " + matched.length + " 个匹配城市"
      : regionLabel + "共 " + scopedCities.length + " 城";

    if (matched.length === 0) {
      els.cityList.innerHTML = '<div class="py-10 px-3 text-center text-[15px] text-slate-500 dark:text-slate-400">未找到匹配城市，请尝试切换 Tab 或输入城市名/拼音</div>';
      return;
    }

    var html = '<div class="flex flex-wrap">';
    if (activeRegionTab === "overseas") {
      var ovActiveCls = "w-full min-h-[54px] px-2.5 py-2 rounded-xl border border-brand-500 bg-brand-500 text-white text-left cursor-pointer shadow-control flex flex-col justify-center";
      var ovNormalCls = "w-full min-h-[54px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-left cursor-pointer active:opacity-75 flex flex-col justify-center";
      matched.forEach(function (c) {
        var isActive = String(c.city_id) === String(selectedCityId);
        var freqText = c.frequency === "quarterly" ? "季度" : "月度";
        var subText = [c.country || "", c.source_short || "", freqText].filter(Boolean).join(" · ");
        var subCls = isActive ? "text-[11px] text-white/80 truncate mt-0.5" : "text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5";
        html +=
          '<div class="w-1/2 p-1">' +
          '<button type="button" class="' + (isActive ? ovActiveCls : ovNormalCls) + '" data-city-id="' + c.city_id + '">' +
          '<span class="text-[15px] font-bold truncate">' + escapeHtml(c.city_name) + "</span>" +
          '<span class="' + subCls + '">' + escapeHtml(subText) + "</span>" +
          "</button></div>";
      });
    } else {
      var activeCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-brand-500 bg-brand-500 text-white text-[15px] font-bold text-center truncate cursor-pointer shadow-control";
      var normalCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-[15px] font-medium text-center truncate cursor-pointer active:opacity-75";
      matched.forEach(function (c) {
        var isActive = String(c.city_id) === String(selectedCityId);
        html +=
          '<div class="w-1/3 p-1">' +
          '<button type="button" class="' + (isActive ? activeCls : normalCls) + '" data-city-id="' + c.city_id + '">' +
          escapeHtml(c.city_name) +
          "</button></div>";
      });
    }
    html += "</div>";
    els.cityList.innerHTML = html;
  }

  function openCityModal() {
    if (!meta) return;
    var curCity = findCityById(selectedCityId);
    activeRegionTab = (curCity && curCity.region === "overseas") ? "overseas" : "domestic";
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

  async function fetchJson(url, signal) {
    var resp = await fetch(url, { signal: signal, headers: { Accept: "application/json" } });
    if (!resp.ok) {
      var detail = "HTTP " + resp.status;
      try {
        var body = await resp.json();
        if (body && body.detail) detail = body.detail;
      } catch (e) {}
      throw new Error(detail);
    }
    return resp.json();
  }

  function renderAll(data, resetScroll) {
    var nextFreq = (data && data.frequency) || "monthly";
    if (nextFreq !== lastChartFrequency) {
      zoomSlotW = null;
      lastChartFrequency = nextFreq;
    }
    currentData = data;
    hideError();
    renderHeader(data);
    drawChart(data, resetScroll !== false);
  }

  async function fetchYearSeries(q, year, signal, bypassCache) {
    var cacheKey = [year, q.city_id, q.dwelling, q.area].join("|");
    if (!bypassCache && seriesCache.has(cacheKey)) {
      return seriesCache.get(cacheKey);
    }
    var data = await fetchJson(
      apiUrl("/api/series", {
        city_id: q.city_id,
        dwelling: q.dwelling,
        area: q.area,
        year: year
      }),
      signal
    );
    seriesCache.set(cacheKey, data);
    return data;
  }

  async function loadSeries(bypassCache) {
    if (!meta) return;
    var q = getState();
    syncUrlState(q);
    var years = getTargetYears();

    var allCached = !bypassCache && years.every(function (y) {
      return seriesCache.has([y, q.city_id, q.dwelling, q.area].join("|"));
    });
    if (allCached) {
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      setLoading(false);
      renderAll(mergeTimeline(years.map(function (y) {
        return seriesCache.get([y, q.city_id, q.dwelling, q.area].join("|"));
      })), true);
      return;
    }

    if (activeController) {
      activeController.abort();
    }
    activeController = new AbortController();
    var signal = activeController.signal;

    setLoading(true);
    try {
      var yearPayloads = await Promise.all(years.map(function (y) {
        return fetchYearSeries(q, y, signal, bypassCache);
      }));
      renderAll(mergeTimeline(yearPayloads), true);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      showError("获取指数数据失败：" + (err.message || "网络异常"));
    } finally {
      if (!signal.aborted) {
        setLoading(false);
      }
    }
  }

  function applyZoom(nextSlotW, anchorViewportX) {
    if (!chartLayout || !currentData) return;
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
    drawChart(currentData, false);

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
      drawChart(currentData, true);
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

  function syncViewportHeight() {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
    if (h > 0 && els.cityModal.hidden) {
      R.style.setProperty("--app-height", Math.floor(h) + "px");
    }
    drawChart(currentData, false);
  }

  async function init() {
    hideError();
    setLoading(true);
    syncViewportHeight();
    try {
      meta = await fetchJson(apiUrl("/api/meta"));
      var initQ = readInitialParams();

      fillSelect(els.sT, meta.dwellings, function (d) { return d.code; }, function (d) { return d.short_name; });
      fillSelect(els.sS, meta.areas, function (a) { return a.code; }, function (a) { return a.label; });

      selectedCityId = String(meta.cities[0].city_id);
      if (initQ.city_id && findCityById(initQ.city_id)) {
        selectedCityId = String(initQ.city_id);
      } else if (initQ.city) {
        var matched = meta.cities.find(function (c) { return c.city_name === initQ.city; });
        if (matched) selectedCityId = String(matched.city_id);
      }
      var initCity = findCityById(selectedCityId);
      if (initCity) els.cityLabel.textContent = initCity.city_name;
      els.cityBtn.disabled = false;

      if (initQ.dwelling && meta.dwellings.some(function (d) { return d.code === initQ.dwelling; })) {
        savedDomesticDwelling = initQ.dwelling;
        els.sT.value = initQ.dwelling;
      }
      if (initQ.area && meta.areas.some(function (a) { return a.code === initQ.area; })) {
        savedDomesticArea = initQ.area;
        els.sS.value = initQ.area;
      }
      syncFilterControls(initCity);

      await loadSeries(false);
    } catch (err) {
      showError("初始化元数据失败：" + (err.message || "无法连接后端服务"));
      setLoading(false);
    }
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
    var btn = e.target && e.target.closest ? e.target.closest("button[data-city-id]") : null;
    if (!btn) return;
    selectedCityId = btn.getAttribute("data-city-id");
    var chosen = findCityById(selectedCityId);
    if (chosen) els.cityLabel.textContent = chosen.city_name;
    syncFilterControls(chosen);
    closeCityModal();
    loadSeries(false);
  });

  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.keyCode === 27) && !els.cityModal.hidden) {
      closeCityModal();
    }
  });

  ["sT", "sS"].forEach(function (id) {
    els[id].addEventListener("change", function () {
      if (!els.sT.disabled) savedDomesticDwelling = els.sT.value;
      if (!els.sS.disabled) savedDomesticArea = els.sS.value;
      loadSeries(false);
    });
  });

  els.retryBtn.addEventListener("click", function () {
    if (!meta) {
      init();
    } else {
      loadSeries(true);
    }
  });

  if (typeof window.ResizeObserver === "function") {
    new window.ResizeObserver(function () { drawChart(currentData, false); }).observe(els.bx);
  }
  window.addEventListener("resize", syncViewportHeight);

  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) {
      mq.addEventListener("change", function () { drawChart(currentData, false); });
    }
  }

  bindChartInteractions();
  init();
})();

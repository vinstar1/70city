(function () {
  "use strict";

  var R = document.getElementById("hpi");
  if (!R) return;

  function $(id) {
    return R.querySelector("#" + id);
  }

  var API_BASE = (R.dataset.apiBase || window.HPI_API_BASE || "").replace(/\/+$/, "");

  var els = {
    period: $("period"),
    sY: $("sY"),
    cityBtn: $("cityBtn"),
    cityLabel: $("cityLabel"),
    sT: $("sT"),
    sS: $("sS"),
    err: $("err"),
    errMsg: $("errMsg"),
    retryBtn: $("retryBtn"),
    card: $("card"),
    tt: $("tt"),
    bx: $("bx"),
    sv: $("sv"),
    empty: $("empty"),
    ft: $("ft"),
    cityModal: $("cityModal"),
    pickerBackdrop: $("pickerBackdrop"),
    pickerClose: $("pickerClose"),
    citySearch: $("citySearch"),
    citySearchClear: $("citySearchClear"),
    pickerMeta: $("pickerMeta"),
    cityList: $("cityList")
  };

  var meta = null;
  var selectedCityId = "";
  var currentData = null;
  var activeController = null;
  var seriesCache = new Map();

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
    sp.set("dwelling", q.dwelling);
    sp.set("area", q.area);
    if (meta && meta.years.length > 1) {
      sp.set("year", q.year);
    }
    window.history.replaceState(null, "", window.location.pathname + "?" + sp.toString());
  }

  function getState() {
    return {
      city_id: selectedCityId,
      dwelling: els.sT.value,
      area: els.sS.value,
      year: els.sY.value || String((meta && meta.dataset.latest_year) || "")
    };
  }

  function renderHeader(data) {
    var q = data.query;
    els.cityLabel.textContent = q.city_name;
    els.tt.textContent = q.city_name + " · " + q.dwelling_short + " · " + q.area_label;
    els.ft.textContent = "来源：国家统计局 · 截至" + q.year + "年" + data.latest_month + "月（" + data.latest_publish_date + "发布）";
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

  function niceStep(range) {
    var w = range / 4;
    var p = Math.pow(10, Math.floor(Math.log(w) / Math.LN10));
    var n = w / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  function drawChart(data) {
    if (!data) return;
    var mom = data.series.mom || [];
    var hasAny = data.series.has_mom;
    els.empty.hidden = hasAny;
    els.sv.style.display = hasAny ? "block" : "none";
    if (!hasAny) { els.sv.innerHTML = ""; return; }
    var W = els.bx.clientWidth;
    var H = els.bx.clientHeight;
    if (!W || !H) return;
    els.sv.setAttribute("viewBox", "0 0 " + W + " " + H);

    // 用环比指数链式还原年内价格指数，得到每月 K 线的开盘/收盘
    var candles = [];
    var level = 100;
    for (var i = 0; i < 12; i += 1) {
      var v = mom[i];
      if (v === null || v === undefined) continue;
      var openLevel = level;
      var closeLevel = level * v / 100;
      candles.push({
        month: i + 1,
        openPct: openLevel - 100,
        closePct: closeLevel - 100,
        delta: momDelta(v)
      });
      level = closeLevel;
    }
    if (!candles.length) { els.sv.innerHTML = ""; return; }

    var cs = getComputedStyle(R);
    var col = function (name) { return cs.getPropertyValue(name).trim(); };
    var upColor = "#E53935";
    var downColor = "#16A34A";
    var subColor = col("--sub");
    var lineColor = col("--line");
    var cardColor = col("--card");

    var vals = [0];
    candles.forEach(function (c) { vals.push(c.openPct, c.closePct); });
    var lo = Math.min.apply(null, vals);
    var hi = Math.max.apply(null, vals);
    if (hi - lo < 0.4) {
      var mid = (hi + lo) / 2;
      lo = mid - 0.2;
      hi = mid + 0.2;
    }
    var sp = niceStep(hi - lo);
    var origLo = lo;
    var origHi = hi;
    lo = Math.floor(lo / sp) * sp;
    hi = Math.ceil(hi / sp) * sp;
    if (origLo - lo < sp * 0.2) lo -= sp;
    if (hi - origHi < sp * 0.2) hi += sp;

    var pl = 48;
    var pr = 12;
    var pt = 30;
    var pb = 26;
    var iw = W - pl - pr;
    var ih = H - pt - pb;
    if (iw <= 30 || ih <= 30) return;

    function Y(v) {
      return pt + ih * (1 - (v - lo) / (hi - lo));
    }

    var svg = "";
    for (var gv = lo; gv <= hi + 1e-9; gv += sp) {
      var gy = Y(gv);
      var isZero = Math.abs(gv) < 1e-9;
      svg +=
        '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + gy + '" y2="' + gy + '" stroke="' + (isZero ? subColor : lineColor) + '"' +
        (isZero ? ' stroke-dasharray="4 3" stroke-opacity="0.7"' : "") + "/>" +
        '<text x="4" y="' + (gy + 4) + '" font-size="11" font-weight="' + (isZero ? "700" : "400") + '" text-anchor="start" fill="' + subColor + '">' + formatAxisPct(gv) + "</text>";
    }

    var n = candles.length;
    var slotW = iw / n;
    var bodyW = Math.max(8, Math.min(22, slotW * 0.46));
    var compactMonth = slotW < 27;
    var placedLabels = [];
    function labelCollides(box) {
      for (var p = 0; p < placedLabels.length; p += 1) {
        var o = placedLabels[p];
        if (!(box.x2 < o.x1 || box.x1 > o.x2 || box.y2 < o.y1 || box.y1 > o.y2)) {
          return true;
        }
      }
      return false;
    }
    candles.forEach(function (c, idx) {
      var cx = pl + slotW * (idx + 0.5);
      var yo = Y(c.openPct);
      var yc = Y(c.closePct);
      var top = Math.min(yo, yc);
      var bottom = Math.max(yo, yc);
      var h = Math.max(2, bottom - top);
      var isUp = c.delta > 0;
      var isDown = c.delta < 0;
      var color = isUp ? upColor : (isDown ? downColor : subColor);
      if (isUp) {
        svg += '<rect x="' + (cx - bodyW / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bodyW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5" fill="' + cardColor + '" stroke="' + upColor + '" stroke-width="1.6"/>';
      } else if (isDown) {
        svg += '<rect x="' + (cx - bodyW / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bodyW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1.5" fill="' + downColor + '" stroke="' + downColor + '" stroke-width="1.2"/>';
      } else {
        var ym = Y(c.closePct);
        svg += '<line x1="' + (cx - bodyW / 2).toFixed(1) + '" x2="' + (cx + bodyW / 2).toFixed(1) + '" y1="' + ym.toFixed(1) + '" y2="' + ym.toFixed(1) + '" stroke="' + subColor + '" stroke-width="2" stroke-linecap="round"/>';
      }
      var pctText = formatMomPct(c.delta);
      var fontSize = compactMonth ? 9 : 10;
      var textW = pctText.length * fontSize * 0.62;
      var candidates = [
        top - 6,
        bottom + fontSize + 3,
        top - 6 - (fontSize + 3),
        bottom + fontSize * 2 + 6
      ];
      var labelY = candidates[0];
      for (var ci = 0; ci < candidates.length; ci += 1) {
        var ly = candidates[ci];
        var box = { x1: cx - textW / 2 - 1, x2: cx + textW / 2 + 1, y1: ly - fontSize, y2: ly + 2 };
        if (box.y1 < 8 || box.y2 > H - pb - 2) continue;
        if (!labelCollides(box)) {
          labelY = ly;
          placedLabels.push(box);
          break;
        }
        if (ci === candidates.length - 1) {
          labelY = ly;
          placedLabels.push(box);
        }
      }
      svg +=
        '<text x="' + cx.toFixed(1) + '" y="' + labelY.toFixed(1) + '" font-size="' + fontSize + '" font-weight="700" text-anchor="middle" fill="' + color + '" stroke="' + cardColor + '" stroke-width="3" stroke-linejoin="round" paint-order="stroke">' + pctText + "</text>";
      var mLabel = compactMonth ? String(c.month) : c.month + "月";
      svg += '<text x="' + cx.toFixed(1) + '" y="' + (H - 7) + '" font-size="' + (compactMonth ? 10 : 11) + '" text-anchor="middle" fill="' + subColor + '">' + mLabel + "</text>";
    });

    els.sv.innerHTML = svg;
  }

  function renderCityList(keyword) {
    if (!meta) return;
    var q = String(keyword || "").trim().toLowerCase();
    els.citySearchClear.hidden = q.length === 0;

    var matched = meta.cities.filter(function (c) {
      if (!q) return true;
      var hay = [c.city_name, c.province || "", c.tier_label || "", c.pinyin || "", c.initials || ""]
        .join(" ")
        .toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    els.pickerMeta.textContent = q
      ? "找到 " + matched.length + " 个匹配城市"
      : "共 " + meta.cities.length + " 城";

    if (matched.length === 0) {
      els.cityList.innerHTML = '<div class="py-10 px-3 text-center text-[15px] text-slate-500 dark:text-slate-400">未找到匹配城市，请尝试输入城市名或首字母</div>';
      return;
    }

    var activeCls = "w-full mb-1.5 px-3 py-2.5 rounded-xl border border-brand-500 bg-brand-500 text-white text-[15px] font-bold text-left flex items-center justify-between cursor-pointer shadow-control";
    var normalCls = "w-full mb-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-[15px] font-medium text-left flex items-center justify-between cursor-pointer active:opacity-75";

    var html = "";
    matched.forEach(function (c) {
      var isActive = String(c.city_id) === String(selectedCityId);
      var sub = c.province || c.tier_label || "";
      var subCls = isActive ? "text-white opacity-80" : "text-slate-400 dark:text-slate-500";
      html +=
        '<button type="button" class="' + (isActive ? activeCls : normalCls) + '" data-city-id="' + c.city_id + '">' +
        '<span class="truncate">' + escapeHtml(c.city_name) + "</span>" +
        (sub ? '<span class="flex-shrink-0 ml-2 text-[12px] font-normal ' + subCls + '">' + escapeHtml(sub) + "</span>" : "") +
        "</button>";
    });
    els.cityList.innerHTML = html;
  }

  function openCityModal() {
    if (!meta) return;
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

  function renderAll(data) {
    currentData = data;
    hideError();
    renderHeader(data);
    drawChart(data);
  }

  async function loadSeries(bypassCache) {
    if (!meta) return;
    var q = getState();
    syncUrlState(q);

    var cacheKey = [q.year, q.city_id, q.dwelling, q.area].join("|");
    if (!bypassCache && seriesCache.has(cacheKey)) {
      renderAll(seriesCache.get(cacheKey));
      return;
    }

    if (activeController) {
      activeController.abort();
    }
    activeController = new AbortController();
    var signal = activeController.signal;

    setLoading(true);
    try {
      var data = await fetchJson(
        apiUrl("/api/series", {
          city_id: q.city_id,
          dwelling: q.dwelling,
          area: q.area,
          year: q.year
        }),
        signal
      );
      seriesCache.set(cacheKey, data);
      renderAll(data);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      showError("获取指数数据失败：" + (err.message || "网络异常"));
    } finally {
      if (!signal.aborted) {
        setLoading(false);
      }
    }
  }

  function syncViewportHeight() {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
    if (h > 0 && els.cityModal.hidden) {
      R.style.setProperty("--app-height", Math.floor(h) + "px");
    }
    drawChart(currentData);
  }

  async function init() {
    hideError();
    setLoading(true);
    syncViewportHeight();
    try {
      meta = await fetchJson(apiUrl("/api/meta"));
      var initQ = readInitialParams();

      els.period.textContent = meta.dataset.latest_year + "年1-" + meta.dataset.latest_month + "月";

      fillSelect(els.sT, meta.dwellings, function (d) { return d.code; }, function (d) { return d.short_name; });
      fillSelect(els.sS, meta.areas, function (a) { return a.code; }, function (a) { return a.label; });
      fillSelect(els.sY, meta.years, function (y) { return y; }, function (y) { return y + "年"; });
      els.sY.hidden = meta.years.length <= 1;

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
        els.sT.value = initQ.dwelling;
      }
      if (initQ.area && meta.areas.some(function (a) { return a.code === initQ.area; })) {
        els.sS.value = initQ.area;
      }
      if (initQ.year && meta.years.includes(Number(initQ.year))) {
        els.sY.value = initQ.year;
      }

      await loadSeries(false);
    } catch (err) {
      els.period.textContent = "未连接";
      showError("初始化元数据失败：" + (err.message || "无法连接后端服务"));
      setLoading(false);
    }
  }

  els.cityBtn.addEventListener("click", openCityModal);
  els.pickerClose.addEventListener("click", closeCityModal);
  els.pickerBackdrop.addEventListener("click", closeCityModal);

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
    closeCityModal();
    loadSeries(false);
  });

  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.keyCode === 27) && !els.cityModal.hidden) {
      closeCityModal();
    }
  });

  ["sT", "sS", "sY"].forEach(function (id) {
    els[id].addEventListener("change", function () { loadSeries(false); });
  });

  els.retryBtn.addEventListener("click", function () {
    if (!meta) {
      init();
    } else {
      loadSeries(true);
    }
  });

  if (typeof window.ResizeObserver === "function") {
    new window.ResizeObserver(function () { drawChart(currentData); }).observe(els.bx);
  }
  window.addEventListener("resize", syncViewportHeight);

  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) {
      mq.addEventListener("change", function () { drawChart(currentData); });
    }
  }

  init();
})();

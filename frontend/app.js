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
    momGrid: $("momGrid"),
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

  function drawChart(data) {
    if (!data) return;
    var mom = data.series.mom || [];
    var hasAny = data.series.has_mom;
    els.empty.hidden = hasAny;
    els.momGrid.hidden = !hasAny;
    if (!hasAny) {
      els.momGrid.innerHTML = "";
      return;
    }

    var html = "";
    for (var i = 0; i < 12; i += 1) {
      var delta = momDelta(mom[i]);
      var cls = "hpi-mom-tile is-empty";
      if (delta !== null) {
        if (delta > 0) cls = "hpi-mom-tile is-up";
        else if (delta < 0) cls = "hpi-mom-tile is-down";
        else cls = "hpi-mom-tile is-flat";
      }
      html +=
        '<div class="' + cls + '" role="listitem">' +
        '<span class="hpi-mom-month">' + (i + 1) + "月</span>" +
        '<span class="hpi-mom-pct">' + formatMomPct(delta) + "</span>" +
        "</div>";
    }
    els.momGrid.innerHTML = html;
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

    var activeCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-brand-500 bg-brand-500 text-white text-[15px] font-bold text-center truncate cursor-pointer shadow-control";
    var normalCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-[15px] font-medium text-center truncate cursor-pointer active:opacity-75";

    var html = '<div class="flex flex-wrap -m-1">';
    matched.forEach(function (c) {
      var isActive = String(c.city_id) === String(selectedCityId);
      html +=
        '<div class="w-1/3 p-1">' +
        '<button type="button" class="' + (isActive ? activeCls : normalCls) + '" data-city-id="' + c.city_id + '">' +
        escapeHtml(c.city_name) +
        "</button></div>";
    });
    html += "</div>";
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

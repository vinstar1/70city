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
    tp: $("tp"),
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
  var chartGeo = null;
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

  function niceStep(range) {
    var w = range / 4;
    var p = Math.pow(10, Math.floor(Math.log(w) / Math.LN10));
    var n = w / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  function drawChart(data) {
    if (!data) return;
    var W = els.bx.clientWidth;
    var H = els.bx.clientHeight;
    if (!W || !H) return;

    var mom = data.series.mom;
    var yoy = data.series.yoy;
    var hasAny = data.series.has_mom || data.series.has_yoy;
    els.empty.hidden = hasAny;

    els.sv.setAttribute("viewBox", "0 0 " + W + " " + H);

    var allVals = mom
      .concat(yoy)
      .filter(function (v) { return v !== null && v !== undefined; })
      .concat([100]);
    var lo = Math.min.apply(null, allVals);
    var hi = Math.max.apply(null, allVals);
    if (hi - lo < 1) {
      lo -= 0.5;
      hi += 0.5;
    }

    var sp = niceStep(hi - lo);
    var a = lo;
    var b = hi;
    lo = Math.floor(lo / sp) * sp;
    hi = Math.ceil(hi / sp) * sp;
    if (a - lo < sp * 0.2) lo -= sp;
    if (hi - b < sp * 0.2) hi += sp;

    var pl = 42;
    var pr = 18;
    var pt = 22;
    var pb = 28;
    var iw = W - pl - pr;
    var ih = H - pt - pb;
    if (iw <= 20 || ih <= 20) return;

    var X = function (i) { return pl + (iw * i) / 11; };
    var Y = function (v) { return pt + ih * (1 - (v - lo) / (hi - lo)); };

    var cs = getComputedStyle(R);
    var col = function (name) { return cs.getPropertyValue(name).trim(); };
    var momColor = col("--mom");
    var yoyColor = col("--yoy");
    var subColor = col("--sub");
    var lineColor = col("--line");
    var cardColor = col("--card");

    var defs =
      '<defs>' +
      '<linearGradient id="gMom" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + momColor + '" stop-opacity="0.14"/>' +
      '<stop offset="100%" stop-color="' + momColor + '" stop-opacity="0"/>' +
      '</linearGradient>' +
      '<linearGradient id="gYoy" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + yoyColor + '" stop-opacity="0.12"/>' +
      '<stop offset="100%" stop-color="' + yoyColor + '" stop-opacity="0"/>' +
      '</linearGradient>' +
      '</defs>';

    var svg = defs;
    for (var v = lo; v <= hi + 1e-9; v += sp) {
      var y = Y(v);
      var isBase = Math.abs(v - 100) < 1e-9;
      svg +=
        '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="' + (isBase ? subColor : lineColor) + '"' +
        (isBase ? ' stroke-dasharray="4 3" stroke-opacity="0.7"' : "") + "/>" +
        '<text x="' + (pl - 7) + '" y="' + (y + 4) + '" font-size="12" font-weight="' + (isBase ? "700" : "400") + '" text-anchor="end" fill="' + subColor + '">' + (+v.toFixed(2)) + "</text>";
    }

    var compactMonth = iw < 320;
    for (var i = 0; i < 12; i += 1) {
      var label = compactMonth ? (i === 11 ? "12月" : String(i + 1)) : (i + 1) + "月";
      svg += '<text x="' + X(i) + '" y="' + (H - 7) + '" font-size="12" text-anchor="middle" fill="' + subColor + '">' + label + "</text>";
    }

    var baseBottomY = pt + ih;
    var buildLine = function (arr, strokeColor, width, seriesName, gradId) {
      var d = "";
      var areaD = "";
      var segStartX = null;
      var lastX = null;
      var pen = false;
      var dots = "";
      arr.forEach(function (val, idx) {
        if (val === null || val === undefined) {
          if (pen && segStartX !== null && lastX !== null) {
            areaD += "L" + lastX + " " + baseBottomY + " L" + segStartX + " " + baseBottomY + " Z ";
          }
          pen = false;
          segStartX = null;
          return;
        }
        var x = X(idx);
        var py = Y(val);
        if (!pen) {
          d += "M" + x + " " + py + " ";
          areaD += "M" + x + " " + py + " ";
          segStartX = x;
        } else {
          d += "L" + x + " " + py + " ";
          areaD += "L" + x + " " + py + " ";
        }
        lastX = x;
        pen = true;
        dots += '<circle data-series="' + seriesName + '" cx="' + x + '" cy="' + py + '" r="3.6" fill="' + cardColor + '" stroke="' + strokeColor + '" stroke-width="2.2"/>';
      });
      if (pen && segStartX !== null && lastX !== null) {
        areaD += "L" + lastX + " " + baseBottomY + " L" + segStartX + " " + baseBottomY + " Z ";
      }
      var fill = areaD ? '<path d="' + areaD + '" fill="url(#' + gradId + ')" stroke="none"/>' : "";
      var path = d
        ? '<path data-series="' + seriesName + '" d="' + d + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + width + '" stroke-linejoin="round" stroke-linecap="round"/>'
        : "";
      return fill + path + dots;
    };

    function buildValueLabels() {
      var placed = [];
      var items = [];
      var seriesDefs = [
        { name: "mom", arr: mom, color: momColor, other: yoy },
        { name: "yoy", arr: yoy, color: yoyColor, other: mom }
      ];

      seriesDefs.forEach(function (sd) {
        var validIdxs = [];
        var minIdx = -1;
        var maxIdx = -1;
        for (var k = 0; k < 12; k += 1) {
          if (sd.arr[k] !== null && sd.arr[k] !== undefined) {
            validIdxs.push(k);
            if (minIdx === -1 || sd.arr[k] < sd.arr[minIdx]) minIdx = k;
            if (maxIdx === -1 || sd.arr[k] > sd.arr[maxIdx]) maxIdx = k;
          }
        }
        if (validIdxs.length === 0) return;
        var firstIdx = validIdxs[0];
        var lastIdx = validIdxs[validIdxs.length - 1];

        validIdxs.forEach(function (k) {
          var prio = 1;
          if (k === lastIdx || k === firstIdx) prio = 3;
          else if (k === minIdx || k === maxIdx) prio = 2;
          var val = sd.arr[k];
          var otherVal = sd.other[k];
          var preferAbove = otherVal === null || otherVal === undefined || val >= otherVal;
          items.push({
            idx: k,
            val: val,
            color: sd.color,
            name: sd.name,
            prio: prio,
            preferAbove: preferAbove
          });
        });
      });

      items.sort(function (a, b) {
        if (b.prio !== a.prio) return b.prio - a.prio;
        return a.idx - b.idx;
      });

      function collides(box) {
        for (var p = 0; p < placed.length; p += 1) {
          var o = placed[p];
          if (!(box.x2 < o.x1 || box.x1 > o.x2 || box.y2 < o.y1 || box.y1 > o.y2)) {
            return true;
          }
        }
        return false;
      }

      var out = "";
      var minY = 12;
      var maxY = pt + ih - 3;

      items.forEach(function (it) {
        var text = it.val.toFixed(1);
        var halfW = (text.length * 5.6) / 2;
        var cx = Math.max(pl + halfW - 2, Math.min(W - pr - halfW + 2, X(it.idx)));
        var py = Y(it.val);
        var offsets = it.preferAbove ? [-8, -19, 15, 26] : [15, 26, -8, -19];
        var chosenY = null;
        for (var j = 0; j < offsets.length; j += 1) {
          var ty = py + offsets[j];
          if (ty < minY || ty > maxY) continue;
          var box = { x1: cx - halfW - 1.5, y1: ty - 10, x2: cx + halfW + 1.5, y2: ty + 1.5 };
          if (!collides(box)) {
            chosenY = ty;
            placed.push(box);
            break;
          }
        }
        if (chosenY !== null) {
          out +=
            '<text data-label="' + it.name + '" x="' + cx.toFixed(1) + '" y="' + chosenY.toFixed(1) +
            '" font-size="10" font-weight="600" text-anchor="middle" fill="' + it.color +
            '" stroke="' + cardColor + '" stroke-width="3" stroke-linejoin="round" paint-order="stroke">' +
            text + "</text>";
        }
      });
      return out;
    }

    svg +=
      buildLine(yoy, yoyColor, 2.4, "yoy", "gYoy") +
      buildLine(mom, momColor, 2.6, "mom", "gMom") +
      buildValueLabels() +
      '<line id="cr" y1="' + pt + '" y2="' + (pt + ih) + '" stroke="' + subColor + '" opacity="0"/>';

    els.sv.innerHTML = svg;
    chartGeo = {
      X: X,
      pl: pl,
      iw: iw,
      W: W,
      mom: mom,
      yoy: yoy,
      year: data.series.year,
      momColor: momColor,
      yoyColor: yoyColor
    };
    els.tp.classList.add("hidden");
  }

  function formatTipValue(v) {
    if (v === null || v === undefined) return "暂无";
    var delta = Number((v - 100).toFixed(1));
    var sign = delta > 0 ? "+" : "";
    return v.toFixed(1) + "（" + sign + delta.toFixed(1) + "%）";
  }

  function showTooltip(clientX) {
    if (!chartGeo) return;
    var rect = els.bx.getBoundingClientRect();
    var x = clientX - rect.left;
    var i = Math.max(0, Math.min(11, Math.round(((x - chartGeo.pl) / chartGeo.iw) * 11)));
    var cx = chartGeo.X(i);
    var cr = els.sv.querySelector("#cr");
    if (cr) {
      cr.setAttribute("x1", cx);
      cr.setAttribute("x2", cx);
      cr.setAttribute("opacity", "0.55");
    }

    els.tp.innerHTML =
      '<div class="font-bold mb-0.5 text-slate-100">' + chartGeo.year + "年" + (i + 1) + "月</div>" +
      '<div class="flex items-center"><i class="inline-block w-2 h-2 rounded-full flex-shrink-0 mr-1.5" style="background:' + chartGeo.momColor + '"></i><span>环比：' + formatTipValue(chartGeo.mom[i]) + "</span></div>" +
      '<div class="flex items-center"><i class="inline-block w-2 h-2 rounded-full flex-shrink-0 mr-1.5" style="background:' + chartGeo.yoyColor + '"></i><span>同比：' + formatTipValue(chartGeo.yoy[i]) + "</span></div>";
    els.tp.classList.remove("hidden");

    var left = cx + 10;
    if (left + els.tp.offsetWidth > chartGeo.W - 4) {
      left = cx - els.tp.offsetWidth - 10;
    }
    els.tp.style.left = Math.max(4, left) + "px";
  }

  function hideTooltip() {
    els.tp.classList.add("hidden");
    var cr = els.sv.querySelector("#cr");
    if (cr) cr.setAttribute("opacity", "0");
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
      : "按常住人口排序 · 共 " + meta.cities.length + " 城";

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

  els.bx.addEventListener("pointerdown", function (e) { showTooltip(e.clientX); });
  els.bx.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse" || e.buttons) {
      showTooltip(e.clientX);
    }
  });
  els.bx.addEventListener("pointerleave", hideTooltip);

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

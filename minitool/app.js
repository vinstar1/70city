(function () {
  "use strict";

  var R = document.getElementById("hpi");
  var DATA = window.HPI_DATA;
  if (!R || !DATA) return;

  function $(id) {
    return R.querySelector("#" + id);
  }

  var els = {
    period: $("period"),
    cityBtn: $("cityBtn"),
    cityLabel: $("cityLabel"),
    sT: $("sT"),
    sS: $("sS"),
    tt: $("tt"),
    bx: $("bx"),
    sv: $("sv"),
    chartStatus: $("chartStatus"),
    ft: $("ft"),
    cityModal: $("cityModal"),
    pickerBackdrop: $("pickerBackdrop"),
    pickerClose: $("pickerClose"),
    citySearch: $("citySearch"),
    citySearchClear: $("citySearchClear"),
    pickerMeta: $("pickerMeta"),
    cityList: $("cityList")
  };

  var ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
  var OFFSET = DATA.offset;
  var MONTHS = DATA.months;
  var CITIES = DATA.cities;
  var DWELLINGS = DATA.dwellings;
  var AREAS = DATA.areas;
  var PACKED = DATA.packed;

  var state = {
    cityIdx: 0,
    dwellingIdx: 0,
    areaIdx: 0
  };

  var drawTimer = 0;

  function decodeVal(cityIdx, dwellingIdx, areaIdx, metricIdx, monthIdx) {
    var slot = ((((cityIdx * 2 + dwellingIdx) * 4 + areaIdx) * 3 + metricIdx) * MONTHS + monthIdx) * 2;
    var c1 = PACKED.charAt(slot);
    var c2 = PACKED.charAt(slot + 1);
    if (!c1 || !c2 || c1 === "_" || c2 === "_") return null;
    var code = ALPHABET.indexOf(c1) * 36 + ALPHABET.indexOf(c2);
    if (code < 0) return null;
    return (code + OFFSET) / 10;
  }

  function buildSeries(cityIdx, dwellingIdx, areaIdx) {
    var mom = [];
    var m;
    for (m = 0; m < 12; m += 1) {
      mom.push(m < MONTHS ? decodeVal(cityIdx, dwellingIdx, areaIdx, 0, m) : null);
    }
    return { mom: mom };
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
      scheduleDraw();
    } catch (err) {
      // Ignore on unsupported clients; CSS safe-area fallback remains active
    }
  }

  function updateHeader() {
    var city = CITIES[state.cityIdx];
    var dw = DWELLINGS[state.dwellingIdx];
    var ar = AREAS[state.areaIdx];
    els.cityLabel.textContent = city.n;
    els.tt.textContent = city.n + " · " + dw.short + " · " + ar.label;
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

  function drawChart() {
    els.chartStatus.hidden = true;
    var mom = buildSeries(state.cityIdx, state.dwellingIdx, state.areaIdx).mom;
    var hasAny = false;
    var i;
    for (i = 0; i < 12; i += 1) {
      if (mom[i] !== null && mom[i] !== undefined) { hasAny = true; break; }
    }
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

  function scheduleDraw() {
    if (drawTimer) window.clearTimeout(drawTimer);
    drawTimer = window.setTimeout(function () {
      drawTimer = 0;
      drawChart();
    }, 16);
  }

  function renderCityList(keyword) {
    var q = String(keyword || "").trim().toLowerCase();
    els.citySearchClear.hidden = q.length === 0;

    var matched = [];
    var i;
    for (i = 0; i < CITIES.length; i += 1) {
      var c = CITIES[i];
      if (!q) {
        matched.push({ idx: i, city: c });
      } else {
        var hay = (c.n + " " + c.p + " " + c.t + " " + c.py + " " + c.ini).toLowerCase();
        if (hay.indexOf(q) !== -1) {
          matched.push({ idx: i, city: c });
        }
      }
    }

    els.pickerMeta.textContent = q
      ? "找到 " + matched.length + " 个匹配城市"
      : "共 " + CITIES.length + " 城";

    if (matched.length === 0) {
      els.cityList.innerHTML = '<div class="py-10 px-3 text-center text-[15px] text-slate-500 dark:text-slate-400">未找到匹配城市，请尝试输入城市名或首字母</div>';
      return;
    }

    var activeCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-brand-500 bg-brand-500 text-white text-[15px] font-bold text-center truncate cursor-pointer shadow-control";
    var normalCls = "w-full min-h-[42px] px-1.5 py-1.5 rounded-xl border border-slate-200 dark:border-surface-borderDark bg-surface-light dark:bg-surface-subtleDark text-slate-800 dark:text-slate-100 text-[15px] font-medium text-center truncate cursor-pointer active:opacity-75";

    var html = '<div class="flex flex-wrap -m-1">';
    for (i = 0; i < matched.length; i += 1) {
      var item = matched[i];
      var cls = item.idx === state.cityIdx ? activeCls : normalCls;
      html +=
        '<div class="w-1/3 p-1">' +
        '<button type="button" class="' + cls + '" data-city-idx="' + item.idx + '">' +
        escapeHtml(item.city.n) +
        "</button></div>";
    }
    html += "</div>";
    els.cityList.innerHTML = html;
  }

  function openCityModal() {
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
    updateHeader();
    drawChart();
  }

  // Event bindings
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
    new window.ResizeObserver(scheduleDraw).observe(els.bx);
  }

  function handleViewportResize() {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
    if (h > 0 && els.cityModal.hidden) {
      R.style.setProperty("--app-height", Math.floor(h) + "px");
    }
    scheduleDraw();
  }

  window.addEventListener("resize", handleViewportResize);
  if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
    window.visualViewport.addEventListener("resize", handleViewportResize);
  }

  if (typeof window.matchMedia === "function") {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) {
      mq.addEventListener("change", scheduleDraw);
    } else if (mq.addListener) {
      mq.addListener(scheduleDraw);
    }
  }

  // Initialize metadata labels and render first frame
  els.period.textContent = DATA.year + "年1-" + DATA.months + "月";
  els.ft.textContent = "来源：国家统计局 · 截至" + DATA.year + "年" + DATA.months + "月（" + DATA.publishDate + "发布）";

  applyContainerWindowLayout();
  render();
})();

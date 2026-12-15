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
    tp: $("tp"),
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

  var chartGeo = null;
  var drawTimer = 0;

  function decodeVal(cityIdx, dwellingIdx, areaIdx, metricIdx, monthIdx) {
    var slot = ((((cityIdx * 2 + dwellingIdx) * 4 + areaIdx) * 2 + metricIdx) * MONTHS + monthIdx) * 2;
    var c1 = PACKED.charAt(slot);
    var c2 = PACKED.charAt(slot + 1);
    if (!c1 || !c2 || c1 === "_" || c2 === "_") return null;
    var code = ALPHABET.indexOf(c1) * 36 + ALPHABET.indexOf(c2);
    if (code < 0) return null;
    return (code + OFFSET) / 10;
  }

  function buildSeries(cityIdx, dwellingIdx, areaIdx) {
    var mom = [];
    var yoy = [];
    var m;
    for (m = 0; m < 12; m += 1) {
      if (m < MONTHS) {
        mom.push(decodeVal(cityIdx, dwellingIdx, areaIdx, 0, m));
        yoy.push(decodeVal(cityIdx, dwellingIdx, areaIdx, 1, m));
      } else {
        mom.push(null);
        yoy.push(null);
      }
    }
    return { mom: mom, yoy: yoy };
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function niceStep(range) {
    var w = range / 4;
    var p = Math.pow(10, Math.floor(Math.log(w) / Math.LN10));
    var n = w / p;
    var mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return mult * p;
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

  function drawChart() {
    var W = els.bx.clientWidth;
    var H = els.bx.clientHeight;
    if (!W || !H) return;

    var data = buildSeries(state.cityIdx, state.dwellingIdx, state.areaIdx);
    var mom = data.mom;
    var yoy = data.yoy;

    els.chartStatus.hidden = true;
    els.sv.setAttribute("viewBox", "0 0 " + W + " " + H);

    var allVals = [100];
    var idx;
    for (idx = 0; idx < 12; idx += 1) {
      if (mom[idx] !== null) allVals.push(mom[idx]);
      if (yoy[idx] !== null) allVals.push(yoy[idx]);
    }

    var lo = Math.min.apply(null, allVals);
    var hi = Math.max.apply(null, allVals);
    if (hi - lo < 1) {
      lo -= 0.5;
      hi += 0.5;
    }

    var sp = niceStep(hi - lo);
    var origLo = lo;
    var origHi = hi;
    lo = Math.floor(lo / sp) * sp;
    hi = Math.ceil(hi / sp) * sp;
    if (origLo - lo < sp * 0.2) lo -= sp;
    if (hi - origHi < sp * 0.2) hi += sp;

    var pl = 42;
    var pr = 18;
    var pt = 22;
    var pb = 28;
    var iw = W - pl - pr;
    var ih = H - pt - pb;
    if (iw <= 20 || ih <= 20) return;

    function X(i) {
      return pl + (iw * i) / 11;
    }
    function Y(v) {
      return pt + ih * (1 - (v - lo) / (hi - lo));
    }

    var cs = window.getComputedStyle(R);
    function col(name, fallback) {
      var v = cs.getPropertyValue(name);
      return v ? v.trim() : fallback;
    }

    var momColor = col("--mom", "#2563EB");
    var yoyColor = col("--yoy", "#EA7A1C");
    var subColor = col("--sub", "#64748B");
    var lineColor = col("--line", "#E6ECF5");
    var cardColor = col("--card", "#FFFFFF");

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
    var v;
    for (v = lo; v <= hi + 1e-9; v += sp) {
      var y = Y(v);
      var isBase = Math.abs(v - 100) < 1e-9;
      svg +=
        '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="' + (isBase ? subColor : lineColor) + '"' +
        (isBase ? ' stroke-dasharray="4 3" stroke-opacity="0.7"' : "") + "/>" +
        '<text x="' + (pl - 7) + '" y="' + (y + 4) + '" font-size="12" font-weight="' + (isBase ? "700" : "400") + '" text-anchor="end" fill="' + subColor + '">' + (+v.toFixed(2)) + "</text>";
    }

    var compactMonth = iw < 320;
    var i;
    for (i = 0; i < 12; i += 1) {
      var label = compactMonth ? (i === 11 ? "12月" : String(i + 1)) : (i + 1) + "月";
      svg += '<text x="' + X(i) + '" y="' + (H - 7) + '" font-size="12" text-anchor="middle" fill="' + subColor + '">' + label + "</text>";
    }

    var baseBottomY = pt + ih;
    function buildLine(arr, strokeColor, width, seriesName, gradId) {
      var d = "";
      var areaD = "";
      var segStartX = null;
      var lastX = null;
      var pen = false;
      var dots = "";
      var k;
      for (k = 0; k < arr.length; k += 1) {
        var val = arr[k];
        if (val === null) {
          if (pen && segStartX !== null && lastX !== null) {
            areaD += "L" + lastX + " " + baseBottomY + " L" + segStartX + " " + baseBottomY + " Z ";
          }
          pen = false;
          segStartX = null;
          continue;
        }
        var px = X(k);
        var py = Y(val);
        if (!pen) {
          d += "M" + px + " " + py + " ";
          areaD += "M" + px + " " + py + " ";
          segStartX = px;
        } else {
          d += "L" + px + " " + py + " ";
          areaD += "L" + px + " " + py + " ";
        }
        lastX = px;
        pen = true;
        dots += '<circle data-series="' + seriesName + '" cx="' + px + '" cy="' + py + '" r="3.6" fill="' + cardColor + '" stroke="' + strokeColor + '" stroke-width="2.2"/>';
      }
      if (pen && segStartX !== null && lastX !== null) {
        areaD += "L" + lastX + " " + baseBottomY + " L" + segStartX + " " + baseBottomY + " Z ";
      }
      var fill = areaD ? '<path d="' + areaD + '" fill="url(#' + gradId + ')" stroke="none"/>' : "";
      var path = d
        ? '<path data-series="' + seriesName + '" d="' + d + '" fill="none" stroke="' + strokeColor + '" stroke-width="' + width + '" stroke-linejoin="round" stroke-linecap="round"/>'
        : "";
      return fill + path + dots;
    }

    function buildValueLabels() {
      var placed = [];
      var items = [];
      var seriesDefs = [
        { name: "mom", arr: mom, color: momColor, other: yoy },
        { name: "yoy", arr: yoy, color: yoyColor, other: mom }
      ];
      var s;
      for (s = 0; s < seriesDefs.length; s += 1) {
        var sd = seriesDefs[s];
        var validIdxs = [];
        var minIdx = -1;
        var maxIdx = -1;
        var k;
        for (k = 0; k < 12; k += 1) {
          if (sd.arr[k] !== null && sd.arr[k] !== undefined) {
            validIdxs.push(k);
            if (minIdx === -1 || sd.arr[k] < sd.arr[minIdx]) minIdx = k;
            if (maxIdx === -1 || sd.arr[k] > sd.arr[maxIdx]) maxIdx = k;
          }
        }
        if (validIdxs.length === 0) continue;
        var firstIdx = validIdxs[0];
        var lastIdx = validIdxs[validIdxs.length - 1];
        for (k = 0; k < validIdxs.length; k += 1) {
          var mIdx = validIdxs[k];
          var prio = 1;
          if (mIdx === lastIdx || mIdx === firstIdx) prio = 3;
          else if (mIdx === minIdx || mIdx === maxIdx) prio = 2;
          var mVal = sd.arr[mIdx];
          var otherVal = sd.other[mIdx];
          var preferAbove = otherVal === null || otherVal === undefined || mVal >= otherVal;
          items.push({
            idx: mIdx,
            val: mVal,
            color: sd.color,
            name: sd.name,
            prio: prio,
            preferAbove: preferAbove
          });
        }
      }

      items.sort(function (a, b) {
        if (b.prio !== a.prio) return b.prio - a.prio;
        return a.idx - b.idx;
      });

      function collides(box) {
        var p;
        for (p = 0; p < placed.length; p += 1) {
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
      var n;
      for (n = 0; n < items.length; n += 1) {
        var it = items[n];
        var text = it.val.toFixed(1);
        var halfW = (text.length * 5.6) / 2;
        var cx = Math.max(pl + halfW - 2, Math.min(W - pr - halfW + 2, X(it.idx)));
        var py = Y(it.val);
        var offsets = it.preferAbove ? [-8, -19, 15, 26] : [15, 26, -8, -19];
        var chosenY = null;
        var j;
        for (j = 0; j < offsets.length; j += 1) {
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
      }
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
      momColor: momColor,
      yoyColor: yoyColor
    };
    els.tp.classList.add("hidden");
  }

  function scheduleDraw() {
    if (drawTimer) window.clearTimeout(drawTimer);
    drawTimer = window.setTimeout(function () {
      drawTimer = 0;
      drawChart();
    }, 16);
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
    var idx = Math.max(0, Math.min(11, Math.round(((x - chartGeo.pl) / chartGeo.iw) * 11)));
    var cx = chartGeo.X(idx);
    var cr = els.sv.querySelector("#cr");
    if (cr) {
      cr.setAttribute("x1", cx);
      cr.setAttribute("x2", cx);
      cr.setAttribute("opacity", "0.55");
    }

    els.tp.innerHTML =
      '<div class="font-bold mb-0.5 text-slate-100">' + DATA.year + "年" + (idx + 1) + "月</div>" +
      '<div class="flex items-center"><i class="inline-block w-2 h-2 rounded-full flex-shrink-0 mr-1.5" style="background:' + chartGeo.momColor + '"></i><span>环比：' + formatTipValue(chartGeo.mom[idx]) + "</span></div>" +
      '<div class="flex items-center"><i class="inline-block w-2 h-2 rounded-full flex-shrink-0 mr-1.5" style="background:' + chartGeo.yoyColor + '"></i><span>同比：' + formatTipValue(chartGeo.yoy[idx]) + "</span></div>";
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
      : "按常住人口排序 · 共 " + CITIES.length + " 城";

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

  if (typeof window.PointerEvent === "function") {
    els.bx.addEventListener("pointerdown", function (e) {
      showTooltip(e.clientX);
    });
    els.bx.addEventListener("pointermove", function (e) {
      if (e.pointerType === "mouse" || e.buttons) {
        showTooltip(e.clientX);
      }
    });
    els.bx.addEventListener("pointerleave", hideTooltip);
  } else {
    els.bx.addEventListener("touchstart", function (e) {
      if (e.touches && e.touches[0]) showTooltip(e.touches[0].clientX);
    }, { passive: true });
    els.bx.addEventListener("touchmove", function (e) {
      if (e.touches && e.touches[0]) showTooltip(e.touches[0].clientX);
    }, { passive: true });
  }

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

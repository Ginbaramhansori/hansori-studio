/* ============================================================
   HANSORI × HARU STUDIO — studio homepage behaviour
   - fixed header state + scroll progress + hero parallax
   - IntersectionObserver reveals & counters & active nav
   - nav dropdown hand-off (hover / focus-within is CSS)
   - 03 Channels accordion (grid-rows transition + staggered rows)
   - mobile menu
   - pointer tilt (CSS variable based)
   - 10-organization explorer (accessible tabs, crossfade swap,
     mobile collapse/expand panel)
   - back-to-top button (visible after y > 320, smooth scroll / auto on reduced motion)
   - background music toggle (volume .22, sound-ON default intent on the first visit of a session,
     no loop; the 702KB mp3 carries only data-src — the src is assigned on the first user gesture
     or toggle click, so the initial cold load makes zero network request for the audio)
   - chapter dots rail (>=900px): scroll-spy aria-current + smooth scrollIntoView
   ============================================================ */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var MOBILE_MAX = 960;

  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function isMobile() { return window.innerWidth <= MOBILE_MAX; }

  var slideApi = null; /* full-page slide engine (v25) — 아래에서 초기화 */

  /* ---------- Layout helpers (v28) — offsetTop 체인은 sticky 를 풀어 둔 상태(.slide-measure)에서만 읽는다 ---------- */
  function rawLayoutTop(el) {
    var t = 0, n = el;
    while (n) { t += n.offsetTop; n = n.offsetParent; }
    return t;
  }
  function naturalTops(els) {
    root.classList.add('slide-measure');
    var out = els.map(rawLayoutTop);
    root.classList.remove('slide-measure');
    return out;
  }

  /* ---------- Header / progress / parallax ----------
     v28: 스크롤 리스너 1개 · rAF 1회당 1번 · 레이아웃 값(scrollHeight·innerHeight·섹션 위치)은
     캐시하고 resize/load/아코디언 갱신 때만 다시 읽는다 (스크롤 중 강제 리플로우 제거) */
  var header = $('#header');
  var progress = $('#progress');
  var parallaxEls = $$('[data-parallax]');
  var scrollSubs = [];
  var chapterRefresh = null;
  var layoutCache = { max: 0, vh: 1, y: 0 };
  var ticking = false;

  function refreshLayoutCache() {
    layoutCache.vh = window.innerHeight || root.clientHeight || 1;
    layoutCache.max = Math.max(0, root.scrollHeight - layoutCache.vh);
    for (var i = 0; i < parallaxEls.length; i++) {
      var el = parallaxEls[i];
      var p = el.parentElement || el;
      el.__pTop = p.offsetTop;
      el.__pH = p.offsetHeight;
      el.__pSpeed = parseFloat(el.getAttribute('data-parallax')) || 0;
    }
    if (chapterRefresh) chapterRefresh();
  }

  function updateOnScroll() {
    ticking = false;
    var y = window.scrollY || window.pageYOffset || 0;
    layoutCache.y = y;
    if (header) header.classList.toggle('is-scrolled', y > 24);
    if (progress) {
      var max = layoutCache.max;
      var p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      progress.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    }
    if (!reduceMotion && parallaxEls.length) {
      var vh = layoutCache.vh;
      for (var i = 0; i < parallaxEls.length; i++) {
        var el = parallaxEls[i];
        var top = el.__pTop - y, bottom = top + el.__pH;
        if (bottom > -240 && top < vh + 240) {
          var shift = Math.min(y, vh) * el.__pSpeed;
          el.style.transform = 'translate3d(0,' + shift.toFixed(1) + 'px,0)';
        }
      }
    }
    for (var s = 0; s < scrollSubs.length; s++) {
      try { scrollSubs[s](y); } catch (err) {}
    }
  }
  function requestScrollTick() {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(updateOnScroll);
    }
  }
  window.addEventListener('scroll', requestScrollTick, { passive: true });
  window.addEventListener('resize', requestScrollTick, { passive: true });
  updateOnScroll();

  /* ---------- Back to top ---------- */
  var backToTop = $('.back-to-top');
  if (backToTop) {
    var syncBackToTop = function () {
      var show = (window.scrollY || window.pageYOffset || 0) > 320;
      backToTop.classList.toggle('is-visible', show);
      doc.body.classList.toggle('has-btt', show);
    };
    syncBackToTop();
    /* v28: 별도 scroll 리스너 대신 공용 rAF 스크롤 틱에 합류 */
    scrollSubs.push(function (y) { var show = y > 320; backToTop.classList.toggle('is-visible', show); doc.body.classList.toggle('has-btt', show); });
    backToTop.addEventListener('click', function () {
      if (slideApi) { slideApi.goTo(0); return; }
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- Background music (sound ON by default · plays once per session on first entry, no loop) ---------- */
  var bgmBtn = $('.bgm-toggle');
  var bgmAudio = $('#studioBgm');
  if (bgmBtn && bgmAudio) {
    var BGM_VOL = 0.22;
    var BGM_KEY = 'studio_bgm_played_once';
    var bgmMarked = false;
    var bgmPending = false;      /* 켜짐 의도(재생 중이거나 첫 제스처를 기다리는 중) → 버튼은 🔊 아이콘 */
    var bgmGestureArmed = false;
    var bgmGestureTypes = ['pointerdown', 'touchstart', 'click', 'wheel', 'keydown'];
    var bgmLazySrc = bgmAudio.getAttribute('data-src') || ''; /* 702KB mp3 — 첫 사용자 제스처 전에는 src 조차 없다 */
    var bgmSrcLoaded = false;
    bgmAudio.volume = BGM_VOL;

    /* 첫 사용자 제스처/버튼 클릭 때에만 음원 주소를 붙인다 (초기 로드 네트워크 요청 0) */
    var bgmLoadSrc = function () {
      if (bgmSrcLoaded) return;
      bgmSrcLoaded = true;
      if (bgmLazySrc && !bgmAudio.getAttribute('src')) bgmAudio.setAttribute('src', bgmLazySrc);
    };

    var bgmRead = function () { try { return window.sessionStorage.getItem(BGM_KEY) === '1'; } catch (e) { return false; } };
    var bgmWrite = function () { try { window.sessionStorage.setItem(BGM_KEY, '1'); } catch (e) {} };
    var bgmMarkPlayed = function () { if (!bgmMarked) { bgmMarked = true; bgmWrite(); } };

    var syncBgm = function () {
      var playing = !bgmAudio.paused && !bgmAudio.ended;
      if (playing) bgmPending = false;
      var on = playing || bgmPending;
      bgmBtn.classList.toggle('is-on', on);
      bgmBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    };

    var bgmDisarmGesture = function () {
      if (!bgmGestureArmed) return;
      bgmGestureArmed = false;
      bgmGestureTypes.forEach(function (t) { window.removeEventListener(t, bgmFirstGesture, true); });
    };

    var bgmArmGesture = function () {
      if (bgmGestureArmed) return;
      bgmGestureArmed = true;
      /* scroll 는 고정하지 않는다 — 해시(#channels · #studio) 진입·슬라이드 정착의 프로그램 스크롤까지
         사용자 제스처로 오인해 음원을 불러오지 않도록. 실제 스크롤은 wheel·touchstart·pointerdown·keydown 이 잡는다. */
      bgmGestureTypes.forEach(function (t) { window.addEventListener(t, bgmFirstGesture, { capture: true, passive: true }); });
    };

    var bgmFirstGesture = function (ev) {
      /* 토글 버튼을 직접 누른 것은 수동 조작에 맡기고, 스크립트로 만든 비신뢰 이벤트는 무시한다 */
      if (ev && ev.isTrusted === false) return;
      if (ev && ev.target && ev.target.closest && ev.target.closest('.bgm-toggle')) return;
      if (!bgmPending || !bgmAudio.paused) return;
      bgmDisarmGesture();
      bgmStart();
    };

    var bgmStart = function () {
      bgmPending = true;
      bgmLoadSrc();
      bgmAudio.volume = BGM_VOL;
      syncBgm();
      var p = bgmAudio.play();
      if (p && p.then) {
        p.then(function () { bgmMarkPlayed(); bgmDisarmGesture(); syncBgm(); }).catch(function () {
          /* 자동재생 정책으로 거부 — 버튼은 켜짐 의도 유지, 첫 사용자 제스처에서 즉시 1회 재시도 */
          if (!bgmAudio.paused) return;
          bgmPending = true;
          syncBgm();
          bgmArmGesture();
        });
      } else {
        bgmMarkPlayed();
        syncBgm();
      }
    };

    // 1) 세션 첫 진입: 버튼은 켜짐 의도(🔊)만 표시하고, 702KB 음원은 첫 사용자 제스처(탭·클릭·휠·키)나
    //    토글 버튼을 누를 때에만 불러온다. 로딩 시점에 play() 를 미리 호출하지 않으므로
    //    자동재생이 허용된 브라우저에서도 초기 페이지 로드에서 음원 네트워크 요청이 0건이다.
    if (!bgmRead()) {
      bgmPending = true;
      syncBgm();
      bgmArmGesture();
    } else {
      // 같은 세션 재방문: 자동재생은 하지 않고, 버튼도 실제 상태(꺼짐)로
      bgmPending = false;
      syncBgm();
    }

    // 2) 버튼으로 언제든 수동 일시정지 / 재재생 (끝난 뒤 누르면 처음부터)
    bgmBtn.addEventListener('click', function () {
      if (bgmAudio.paused || bgmAudio.ended) {
        if (bgmAudio.ended) { try { bgmAudio.currentTime = 0; } catch (e) {} }
        bgmStart();
      } else {
        bgmPending = false;
        bgmAudio.pause();
      }
    });
    bgmAudio.addEventListener('play', syncBgm);
    bgmAudio.addEventListener('pause', syncBgm);
    bgmAudio.addEventListener('ended', syncBgm);
    syncBgm();
  }

  /* ---------- Reveal on scroll ---------- */
  var revealEls = $$('.reveal');
  var staggerGroups = $$('.stats, .lookbook, .pipeline, .manifesto__aside, .explorer__tabs');
  staggerGroups.forEach(function (group) {
    $$(':scope > .reveal', group).forEach(function (el, i) {
      el.style.setProperty('--d', (i * 55) + 'ms');
    });
  });

  if (reduceMotion || !('IntersectionObserver' in window)) {
    revealEls.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          revealIO.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    revealEls.forEach(function (el) { revealIO.observe(el); });
  }

  /* ---------- Full-page slide engine (v25) ----------
     휠 · 터치 스와이프 · 키보드로 한 장씩 easeInOutCubic 전환.
     활성/지난/다가오는 장에 .slide-current · .slide-past · .slide-next · .slide-peek 를 붙여
     페이드 + 스케일 + 블러→선명 + 시차 등장(.slide-stagger)을 만든다.
     화면보다 큰 슬라이드(모바일의 긴 .work 등)는 안쪽을 자연스럽게 스크롤하게 두고,
     끝자락에서 한 번 더 밀면 다음 장으로 찰칵 넘어간다. prefers-reduced-motion 이면 통째로 비활성. */
  (function slideEngine() {
    if (reduceMotion || !window.requestAnimationFrame) return;

    var SLIDESEL = '.hero,#plate,#manifesto,.interlude,.works .sec-head,.work,.upcoming,.channels .sec-head,.dir__group,.architecture .sec-head,#pipeline,.factories,.explorer,#connect,.footer';
    var STAGGERSEL = '.sec-label,.sec-title,.sec-note,.hero__copy,.hero__visual,.plate__frame,.plate__bar,.manifesto__top,.manifesto__lead,.manifesto__aside,.stats,.work__media,.work__info,.lookbook,.upcoming__main,.upcoming__status,.interlude__quote,.dir__h,.pipe,.explorer__tabs,.explorer__stage,.connect__title,.connect__links,.connect__note,.footer__top,.footer__wordmark,.footer__notice';
    var STATES = ['slide-current', 'slide-past', 'slide-peek', 'slide-next'];
    var COOLDOWN = 680;   /* 짧은 연속 휠 잠금 (ms) */
    var EDGE = 4;         /* 끝자락 판정 여유 (px) */
    var PEEK_RATIO = 0.35; /* 다가오는 장이 화면에 이만큼(비율) 보이면 투명 대신 살짝 들어올린 상태로 */

    var slides = $$(SLIDESEL);
    if (slides.length < 2) return;
    slides.forEach(function (el) {
      el.classList.add('slide-js');
      /* 슬라이드 자신에 걸린 .reveal 은 슬라이드 엔진 상태와 충돌하므로 슬라이드가 관리한다 */
      if (el.classList.contains('reveal')) el.classList.remove('reveal', 'is-in');
    });

    var cur = 0;
    var metrics = [];
    var anim = null;
    var animating = false;
    var wheelLockUntil = 0;
    var idleTimer = null;
    var guardTimer = null;
    var resizeTimer = null;
    var scrollRaf = 0;
    var hooks = [];
    var lastRest = null;
    var touch = null;

    function vh() { return window.innerHeight || root.clientHeight || 1; }
    function yNow() { return window.scrollY || window.pageYOffset || 0; }
    function maxY() { return Math.max(0, root.scrollHeight - vh()); }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
    function active() { return root.classList.contains('slide-motion') && !doc.body.classList.contains('menu-open'); }

    /* v27 — sticky 요소는 offsetTop 이 고정된 위치로 바뀌므로(pin된 만큼 더해짐),
       측정 순간에만 html.slide-measure 로 sticky 를 잠시 풀고(같은 태스크 안 · 페인트 전)
       자연 레이아웃 위치를 스냅해 둔다. 호출부는 전부 이 스냅 위치를 쓴다.
       v28 — 이 강제 리플로우 스냅은 snapDirty 일 때만 실행(초기 1회 · resize 디바운스 · 아코디언/탭 갱신) */
    var snapTops = [], snapDirty = true, snapDocH = -1;
    function snapshotLayout() {
      root.classList.add('slide-measure');
      snapTops = slides.map(rawLayoutTop);
      root.classList.remove('slide-measure');
      snapDocH = root.scrollHeight;
      snapDirty = false;
    }
    function layoutTop(el) {
      var i = slides.indexOf(el);
      if (i >= 0 && snapTops[i] !== undefined) return snapTops[i];
      return rawLayoutTop(el);
    }

    /* ---- v27 계단식 카드 스택: 슬라이드 순서대로 4px 균일 계단 오프셋 + z-index 오름차순 ----
       · --s-smt(스크롤 목표): 헤더 아래 계단 위치에 top 정렬 → 스크롤 정지 위치
       · --s-top(실제 sticky top): 뷰포트보다 긴 섹션은 100vh − 높이로 내려 하단 정렬 고정
         (끝까지 읽히고, 마지막 영역에서 다음 카드가 덮는다 — 잘림·갇힘 0)
       · 길이가 제각각이므로 measure() 때마다 다시 계산한다 */
    var HEADER_FALLBACK = 72, STAIR_BASE = 10, STAIR_STEP = 4;
    function layoutStairs(v) {
      var hdr = parseFloat(window.getComputedStyle(root).getPropertyValue('--header-h')) || HEADER_FALLBACK;
      var base = hdr + STAIR_BASE;
      for (var i = 0; i < slides.length; i++) {
        var el = slides[i];
        var h = el.offsetHeight;
        var want = Math.round(base + i * STAIR_STEP);
        var safe = Math.round(Math.min(want, v - h));
        if (el.__sZ !== i + 1) { el.__sZ = i + 1; el.style.setProperty('--s-z', String(i + 1)); }
        if (el.__sWant !== want) { el.__sWant = want; el.style.setProperty('--s-smt', want + 'px'); }
        if (el.__sTop !== safe) { el.__sTop = safe; el.style.setProperty('--s-top', safe + 'px'); }
      }
      return { base: base };
    }

    /* ---- geometry: 각 슬라이드의 정지 위치(target) · 화면보다 큰지(fits) ----
       v28: 계산 결과를 캐시 — 스크롤 프레임마다 다시 재지 않는다 (snapDirty=false 면 즉시 반환) */
    var measuredVh = 0;
    function measure() {
      if (!snapDirty && metrics.length === slides.length) return metrics;
      var v = vh();
      if (snapDirty) snapshotLayout();
      var max = Math.max(0, root.scrollHeight - v);
      var stairs = layoutStairs(v);
      metrics = slides.map(function (el, i) {
        var top = snapTops[i] !== undefined ? snapTops[i] : rawLayoutTop(el);
        var h = el.offsetHeight, bottom = top + h;
        var smt = Math.round(stairs.base + i * STAIR_STEP); /* = scroll-margin-top(--s-smt) */
        var target = el.classList.contains('footer') ? (bottom - v) : (top - smt);
        target = Math.round(clamp(target, 0, max));
        var lead = top - target;
        return {
          top: top, bottom: bottom, h: h, target: target, lead: lead,
          innerBottom: Math.max(target, Math.round(bottom - v)),
          fits: (lead + h) <= v + 6
        };
      });
      measuredVh = v;
      return metrics;
    }

    function implied(y) {
      var idx = 0;
      for (var i = 0; i < metrics.length; i++) {
        if (metrics[i].target <= y + 6) idx = i;
      }
      return idx;
    }

    /* ---- classes (v28: offsetHeight·getBoundingClientRect 대신 캐시된 metrics만 사용) ---- */
    function applyClasses(idx) {
      if (metrics.length !== slides.length) return;
      var v = measuredVh || vh(), y = yNow();
      for (var i = 0; i < slides.length; i++) {
        var el = slides[i];
        var want;
        if (i === idx) want = 'slide-current';
        else if (i < idx) want = 'slide-past';
        else {
          var m = metrics[i];
          var vis = Math.max(0, Math.min(m.bottom, y + v) - Math.max(m.top, y));
          var denom = Math.max(1, Math.min(m.h, v));
          want = (vis >= denom * PEEK_RATIO) ? 'slide-peek' : 'slide-next';
        }
        for (var s = 0; s < STATES.length; s++) {
          if (STATES[s] !== want && el.classList.contains(STATES[s])) el.classList.remove(STATES[s]);
        }
        if (!el.classList.contains(want)) el.classList.add(want);
        /* v27 — 바로 이전 카드에만 slide-prev (전환 중 '덮이는 카드'로 펼침) */
        if (i === idx - 1) el.classList.add('slide-prev');
        else if (el.classList.contains('slide-prev')) el.classList.remove('slide-prev');
      }
    }

    function armStagger(el) {
      var els = $$(STAGGERSEL, el).filter(function (c) {
        var host = c.closest('.slide-js');
        return !host || host === el;
      });
      if (els.length > 6) els = els.slice(0, 6);
      els.forEach(function (c, i) {
        c.style.setProperty('--si', String(i));
        c.classList.add('slide-stagger');
      });
    }

    /* 1.2초 안에 선명(opacity 1)하게 뜨지 않으면 강제 보장 — 검은 화면·반투명 멈춤 방지 */
    function armGuard(el) {
      window.clearTimeout(guardTimer);
      guardTimer = window.setTimeout(function () {
        if (!el || !el.classList.contains('slide-current')) return;
        var op = parseFloat(window.getComputedStyle(el).opacity);
        if (op < 0.98) el.classList.add('slide-forced');
      }, 1200);
    }

    function setActive(idx, opts) {
      opts = opts || {};
      cur = idx;
      slides.forEach(function (el) { el.classList.remove('slide-forced'); });
      applyClasses(idx);
      if (!opts.initial) {
        armStagger(slides[idx]);
        armGuard(slides[idx]);
      }
      if (!opts.silent) {
        for (var h = 0; h < hooks.length; h++) {
          try { hooks[h](idx, slides[idx]); } catch (err) {}
        }
      }
      if (!animating && metrics[idx]) lastRest = { idx: idx, target: metrics[idx].target };
    }

    /* ---- animated scroll (easeInOutCubic) ---- */
    function stepAnim(now) {
      if (!anim) return;
      if (anim.start === null) anim.start = now;
      var p = Math.min(1, (now - anim.start) / anim.dur);
      var y = anim.from + (anim.to - anim.from) * ease(p);
      window.scrollTo(0, Math.round(y));
      if (p < 1) {
        anim.raf = window.requestAnimationFrame(stepAnim);
      } else {
        var idx = anim.idx, t0 = anim.t0;
        anim = null;
        finishAnim(idx, t0);
      }
    }

    function finishAnim(idx, t0) {
      animating = false;
      measure();
      var y = yNow();
      var now = implied(y);
      if (now !== cur) setActive(now, { silent: true });
      else applyClasses(cur);
      armGuard(slides[cur]);
      lastRest = { idx: cur, target: metrics[cur].target };
      var remain = Math.max(90, 790 - (performance.now() - t0));
      window.setTimeout(function () { if (!animating) root.classList.remove('is-sliding'); }, remain);
    }

    function startAnim(target) {
      target = Math.round(clamp(target, 0, maxY()));
      var from = yNow();
      if (anim) { window.cancelAnimationFrame(anim.raf); anim = null; animating = false; }
      var dist = Math.abs(target - from);
      if (dist <= 1) { window.scrollTo(0, target); return; }
      var dur = clamp(430 + dist * 0.42, 540, 860);
      animating = true;
      root.classList.add('is-sliding');
      anim = { from: from, to: target, start: null, dur: dur, idx: cur, t0: performance.now(), raf: 0 };
      anim.raf = window.requestAnimationFrame(stepAnim);
      wheelLockUntil = performance.now() + COOLDOWN;
    }

    function goTo(idx, opts) {
      opts = opts || {};
      idx = clamp(idx, 0, slides.length - 1);
      measure();
      setActive(idx, { silent: !!opts.silent });
      startAnim(metrics[idx].target);
    }

    /* ---- scroll sync (내부 자유 스크롤·스크롤바·앵커 이동까지 따라감) ---- */
    function resetIdle() {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(settle, 170);
    }

    function onScrollFrame() {
      scrollRaf = 0;
      if (animating) { resetIdle(); return; }
      measure();
      var idx = implied(yNow());
      if (idx !== cur) setActive(idx, {});
      else applyClasses(cur);
      resetIdle();
    }

    function onScroll() {
      if (!scrollRaf) scrollRaf = window.requestAnimationFrame(onScrollFrame);
    }

    function settle() {
      if (animating) return;
      measure();
      var y = yNow();
      var m = metrics[cur];
      if (!m) return;
      if (m.fits) {
        if (Math.abs(y - m.target) <= 2) return;
        var best = cur, bd = Math.abs(y - m.target);
        for (var k = 0; k < metrics.length; k++) {
          var d = Math.abs(y - metrics[k].target);
          if (d < bd) { bd = d; best = k; }
        }
        if (bd > 2) goTo(best, { silent: best === cur });
        return;
      }
      if (y > m.innerBottom + 2) {
        if (cur < slides.length - 1 && (y - m.innerBottom) > 24) goTo(cur + 1);
        else goTo(cur, { silent: true });
      } else if (y < m.target - 2) {
        if (cur > 0 && (m.target - y) > 24) goTo(cur - 1);
        else goTo(cur, { silent: true });
      }
    }

    /* ---- 판단: 이 동작으로 다음 장으로 넘어갈까 / 슬라이드 안쪽을 스크롤할까 ---- */
    function decide(dir) {
      measure();
      var y = yNow();
      var m = metrics[cur];
      if (!m) return 'native';
      if (dir > 0) {
        if (cur >= slides.length - 1) return 'end';
        if (m.fits) return 'go';
        if (y >= m.innerBottom - EDGE) return 'go';
        return 'native';
      }
      if (cur <= 0) return 'end';
      if (m.fits) return 'go';
      if (y <= m.target + EDGE) return 'go';
      return 'native';
    }

    function step(dir) {
      if (decide(dir) !== 'go') return false;
      goTo(cur + dir);
      return true;
    }

    /* ---- wheel ---- */
    function onWheel(e) {
      if (!active()) return;
      if (e.ctrlKey || e.defaultPrevented) return;
      var dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= vh();
      if (Math.abs(dy) < 2) return;
      if (Math.abs(e.deltaX) > Math.abs(dy)) return;
      var now = performance.now();
      if (animating) { e.preventDefault(); return; }
      if (now < wheelLockUntil) { e.preventDefault(); return; }
      var dir = dy > 0 ? 1 : -1;
      var d = decide(dir);
      if (d === 'native') return;            /* 긴 슬라이드 안쪽은 자연 스크롤 */
      e.preventDefault();
      wheelLockUntil = now + COOLDOWN;
      if (d === 'go') goTo(cur + dir);
    }

    /* ---- keyboard ---- */
    function onKey(e) {
      if (!active() || e.defaultPrevented) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target;
      var tag = t && t.tagName ? t.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
      var dir = 0, isSpace = false;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') dir = 1;
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') dir = -1;
      else if (e.key === ' ' || e.key === 'Spacebar') { isSpace = true; dir = e.shiftKey ? -1 : 1; }
      else return;
      if (isSpace && t && t.closest && t.closest('a, button, [role="tab"], [role="button"]')) return;
      if (animating) { e.preventDefault(); return; }
      var d = decide(dir);
      if (d === 'native') return;
      e.preventDefault();
      if (d === 'go') goTo(cur + dir);
    }

    /* ---- touch swipe (세로 이동 56px 이상 + 수직 우세 1.5배, v26: 버튼·링크 위 터치는 슬라이드 100% 무시) ---- */
    var INTERACTIVE_SEL = 'a, button, summary, label, input, select, textarea, [role="button"], [role="tab"], .org-tab, .chapter-dots, .site-header, .header, .bgm-toggle, .back-to-top';
    function isInteractiveTarget(t) {
      return !!(t && t.closest && t.closest(INTERACTIVE_SEL));
    }

    function onTouchStart(e) {
      if (!active() || e.touches.length !== 1) { touch = null; return; }
      var t = e.touches[0];
      /* 터치가 버튼·링크·탭·헤더에서 시작되면 슬라이드 전환을 통째로 무시한다 */
      touch = { x: t.clientX, y: t.clientY, t: performance.now(), dir: 0, handle: false, decided: false, block: isInteractiveTarget(e.target) };
    }

    function onTouchMove(e) {
      if (!touch || !active()) return;
      if (e.touches.length !== 1) { touch = null; return; }
      var t = e.touches[0];
      var dy = t.clientY - touch.y, dx = t.clientX - touch.x;
      if (touch.block) {
        /* 버튼 위 손가락 흔들림(15~25px)은 기본 스크롤도 막아 누르는 버튼이 밀리지 않게. 36px 넘는 확실한 스와이프만 기본 스크롤에 넘김 */
        if (Math.max(Math.abs(dy), Math.abs(dx)) < 36) { if (e.cancelable) e.preventDefault(); return; }
        touch = null;
        return;
      }
      if (!touch.decided) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        touch.decided = true;
        touch.dir = dy < 0 ? 1 : -1;              /* 손가락을 위로 → 다음 장 */
        if (Math.abs(dy) <= Math.abs(dx)) { touch.handle = false; return; }
        touch.handle = animating || decide(touch.dir) !== 'native';
      }
      if (touch.handle && e.cancelable) e.preventDefault();
    }

    function onTouchEnd(e) {
      var tg = touch;
      touch = null;
      if (!tg || tg.block || !tg.decided || !tg.handle || !active()) return;
      if (animating) return;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dy = t.clientY - tg.y, dx = t.clientX - tg.x;
      if (Math.abs(dy) >= 56 && Math.abs(dy) > Math.abs(dx) * 1.5) {
        if (decide(tg.dir) === 'go') goTo(cur + tg.dir);
      }
    }

    /* ---- anchor links · hash ---- */
    function indexFor(el) {
      if (!el) return -1;
      for (var i = 0; i < slides.length; i++) {
        if (slides[i] === el || slides[i].contains(el)) return i;
      }
      for (var j = 0; j < slides.length; j++) {
        if (el.contains(slides[j])) return j;
      }
      return -1;
    }

    function goToId(id) {
      if (!id) return false;
      var el = id === 'top' ? doc.getElementById('top') : doc.getElementById(id);
      if (!el) return false;
      var idx = indexFor(el);
      if (idx < 0) return false;
      goTo(idx);
      return true;
    }

    doc.addEventListener('click', function (e) {
      if (!active() || e.defaultPrevented) return;
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.classList.contains('skip')) return;
      var href = a.getAttribute('href') || '';
      if (href.charAt(0) !== '#' || href.length < 2) return;
      var el = doc.getElementById(href.slice(1));
      if (!el) return;
      var idx = indexFor(el);
      if (idx < 0) return;
      e.preventDefault();
      try { if (window.history && history.pushState) history.pushState(null, '', href); } catch (err) {}
      /* 채널 아코디언 열기 같은 기존 클릭 핸들러(버블)가 끝난 다음 프레임에 이동 */
      window.requestAnimationFrame(function () { goTo(idx); });
    });

    window.addEventListener('hashchange', function () {
      if (!active()) return;
      var id = (location.hash || '').replace(/^#/, '');
      if (id) goToId(id);
      else goTo(0);
    });

    /* ---- init ---- */
    root.classList.add('slide-motion');
    measure();
    var startIdx = 0;
    if (location.hash && location.hash.length > 1) {
      var hEl = doc.getElementById(location.hash.slice(1));
      if (hEl) { var hi = indexFor(hEl); if (hi >= 0) startIdx = hi; }
    }
    cur = startIdx;
    setActive(startIdx, { initial: true });
    if (startIdx > 0) {
      window.scrollTo(0, metrics[startIdx].target);
      window.requestAnimationFrame(function () {
        measure();
        window.scrollTo(0, metrics[cur].target);
        applyClasses(cur);
        armGuard(slides[cur]);
      });
    } else {
      armGuard(slides[0]);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', function () { touch = null; }, { passive: true });

    window.addEventListener('resize', function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        if (animating) return;
        var y = yNow();
        var prev = lastRest;
        snapDirty = true;
        measure();
        refreshLayoutCache();
        if (prev && typeof prev.target === 'number' && Math.abs(y - prev.target) <= 6) {
          window.scrollTo(0, metrics[prev.idx].target);
          if (prev.idx !== cur) setActive(prev.idx, { silent: true });
          else applyClasses(cur);
        } else {
          var idx = implied(y);
          if (idx !== cur) setActive(idx, {});
          else applyClasses(cur);
        }
      }, 180);
    }, { passive: true });

    doc.addEventListener('visibilitychange', function () {
      if (!doc.hidden && !animating) { snapDirty = true; measure(); applyClasses(cur); armGuard(slides[cur]); }
    }, { passive: true });

    /* v27 — 웹폰트 로드·창 load 로 높이가 바뀌면 계단 오프셋(긴 섹션의 하단 정렬 top 포함)을 다시 계산 */
    function remeasureLater() {
      if (animating) return;
      snapDirty = true;
      measure();
      applyClasses(cur);
      refreshLayoutCache();
    }
    window.addEventListener('load', function () { remeasureLater(); window.setTimeout(remeasureLater, 300); }, { passive: true });
    if (doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') {
      doc.fonts.ready.then(function () { remeasureLater(); });
    }

    slideApi = {
      goTo: goTo,
      goToId: goToId,
      index: function () { return cur; },
      isSliding: function () { return animating; },
      onSlideChange: function (fn) { if (typeof fn === 'function') hooks.push(fn); },
      layoutTop: layoutTop,
      count: slides.length,
      slides: slides,
      /* v27: 아코디언·탭으로 슬라이드 높이가 바뀐 뒤 계단 오프셋·목표를 다시 계산 */
      refresh: function () {
        if (animating) return;
        snapDirty = true;
        measure();
        applyClasses(cur);
        armGuard(slides[cur]);
        refreshLayoutCache();
      }
    };

    /* v28.1 — 화면에 보일 때만 무한 애니메이션 재생:
       Hero 별·스탬프·스크롤선, Ticker 는 현재 슬라이드 기준.
       04 Architecture 톱니바퀴·환풍기 회전은 #studio 섹션 자체(헤더·파이프라인·조직 탐색기) 뿐 아니라
       그 윗단계 카드 #channels 부터(슬라이드 인덱스 studioIdx-2 ~ 마지막 아키텍처 슬라이드) 재생하고,
       그보다 멀리 위(#top~#works)나 아래(#connect·footer)일 때만 정지한다.
       안전장치(이중 보장): IntersectionObserver(rootMargin 상하 1화면)로 진입 1화면 전부터 미리 켜 두고,
       슬라이드 변경 훅에서도 인덱스 범위로 켜서 모바일·태블릿에서 판정이 누락되지 않게 한다. */
    var heroEl = $('.hero'), archEl = $('.architecture'), tickerEls = $$('.ticker');
    var studioIdx = -1, studioEnd = -1;
    if (archEl) {
      for (var sj = 0; sj < slides.length; sj++) {
        if (slides[sj] === archEl || archEl.contains(slides[sj])) {
          if (studioIdx < 0) studioIdx = sj;
          studioEnd = sj;
        }
      }
    }
    var archNear = false; /* IO: .architecture 가 상하 1화면(rootMargin 100%) 안에 들어오면 true */
    function archShouldRun(idx) {
      if (!archEl || studioIdx < 0) return false;
      if (idx >= studioIdx - 2 && idx <= studioEnd) return true;
      /* IO 미리 켜기 — 단, #connect·footer(아래 슬라이드)로 넘어가면 끈다 */
      return archNear && idx <= studioEnd;
    }
    function syncAnimVisibility(idx, slideEl) {
      if (heroEl) heroEl.classList.toggle('is-visible', !!slideEl && (slideEl === heroEl || slideEl.contains(heroEl)));
      if (archEl) archEl.classList.toggle('is-visible', archShouldRun(idx));
      for (var t = 0; t < tickerEls.length; t++) {
        tickerEls[t].classList.toggle('is-visible', !!slideEl && slideEl.contains(tickerEls[t]));
      }
    }
    if (archEl && 'IntersectionObserver' in window) {
      try {
        var archIO = new IntersectionObserver(function (entries) {
          var en = entries[entries.length - 1];
          archNear = !!en && en.isIntersecting;
          if (archEl) archEl.classList.toggle('is-visible', archShouldRun(cur));
        }, { rootMargin: '100% 0px 100% 0px' });
        archIO.observe(archEl);
      } catch (err) {}
    }
    syncAnimVisibility(cur, slides[cur]);
    hooks.push(function (idx, slideEl) { syncAnimVisibility(idx, slideEl); });
  })();

  /* ---------- Chapter dots (right rail · ≥900px) ---------- */
  var chapterNav = $('.chapter-dots');
  var chapterDots = $$('.chapter-dot');
  var chapterItems = [];
  chapterDots.forEach(function (btn) {
    var id = btn.getAttribute('data-target');
    var sec = id ? doc.getElementById(id) : null;
    if (sec) chapterItems.push({ id: id, btn: btn, el: sec });
    btn.addEventListener('click', function () {
      if (!sec) return;
      if (slideApi && slideApi.goToId(id)) return;
      sec.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    });
  });
  if (chapterItems.length) {
    var chapterActive = null;
    var chapterPulseTimer = null;
    var chapterTops = [];
    /* v28: 섹션 위치를 캐시(리사이즈·갱신 때만 재측정) — 스크롤마다 getBoundingClientRect 제거 */
    chapterRefresh = function () {
      chapterTops = naturalTops(chapterItems.map(function (it) { return it.el; }));
    };
    var setChapter = function (id) {
      if (id === chapterActive) return;
      chapterActive = id;
      chapterItems.forEach(function (it) {
        if (it.id === id) it.btn.setAttribute('aria-current', 'true');
        else it.btn.removeAttribute('aria-current');
      });
      if (chapterNav) chapterNav.classList.toggle('is-dark', id === 'studio');
    };
    var pulseChapter = function () {
      if (!chapterNav) return;
      chapterNav.classList.remove('is-pulse');
      void chapterNav.offsetWidth;
      chapterNav.classList.add('is-pulse');
      window.clearTimeout(chapterPulseTimer);
      chapterPulseTimer = window.setTimeout(function () { chapterNav.classList.remove('is-pulse'); }, 1350);
    };
    var syncChapter = function (yOpt) {
      if (slideApi && slideApi.isSliding()) return;
      var y = typeof yOpt === 'number' ? yOpt : (window.scrollY || window.pageYOffset || 0);
      var vh = layoutCache.vh;
      var line = vh * 0.42;
      var active = chapterItems[0].id;
      for (var i = 0; i < chapterItems.length; i++) {
        var top = chapterTops[i] !== undefined ? chapterTops[i] : naturalTops([chapterItems[i].el])[0];
        if (top - y <= line) active = chapterItems[i].id;
      }
      if (y >= layoutCache.max - 2) active = chapterItems[chapterItems.length - 1].id;
      setChapter(active);
    };
    /* 슬라이드가 바뀌면 → 그 장이 속한 챕터 점으로 즉시 이동 + 펄스(현재 장 라벨 살짝 보임) */
    if (slideApi) {
      slideApi.onSlideChange(function (idx, slideEl) {
        var top = slideApi.layoutTop(slideEl);
        var active = chapterItems[0].id;
        for (var i = 0; i < chapterItems.length; i++) {
          if (slideApi.layoutTop(chapterItems[i].el) <= top + 8) active = chapterItems[i].id;
        }
        setChapter(active);
        pulseChapter();
      });
    }
    scrollSubs.push(syncChapter);
    chapterRefresh();
    syncChapter();
  }

  /* ---------- Count-up numbers ---------- */
  function animateCount(el) {
    var target = parseInt(el.getAttribute('data-count'), 10) || 0;
    if (reduceMotion) { el.textContent = String(target); return; }
    var dur = 1500;
    var start = null;
    function step(now) {
      if (start === null) start = now;
      var p = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(target * eased));
      if (p < 1) window.requestAnimationFrame(step);
      else el.textContent = String(target);
    }
    window.requestAnimationFrame(step);
  }
  var statsEl = $('.stats');
  if (statsEl) {
    if (!('IntersectionObserver' in window)) {
      $$('[data-count]', statsEl).forEach(animateCount);
    } else {
      var countIO = new IntersectionObserver(function (entries, obs) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            $$('[data-count]', statsEl).forEach(animateCount);
            obs.disconnect();
          }
        });
      }, { threshold: 0.3 });
      countIO.observe(statsEl);
    }
  }

  /* ---------- Active nav link ---------- */
  var navLinks = $$('.nav a[data-nav]');
  var sectionIds = ['manifesto', 'works', 'channels', 'studio', 'connect'];
  if (navLinks.length && 'IntersectionObserver' in window) {
    var navIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var id = entry.target.id;
          navLinks.forEach(function (a) {
            a.classList.toggle('is-active', a.getAttribute('data-nav') === id);
          });
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });
    sectionIds.forEach(function (id) {
      var sec = doc.getElementById(id);
      if (sec) navIO.observe(sec);
    });
  }

  /* ---------- Nav dropdown: let go of focus after picking a submenu link ---------- */
  $$('.nav__item').forEach(function (item) {
    var drop = $('.nav__drop', item);
    if (!drop) return;
    $$('a', drop).forEach(function (a) {
      a.addEventListener('click', function () {
        item.classList.add('is-picked'); /* folds the menu away until the pointer leaves */
        window.setTimeout(function () {
          if (doc.activeElement === a) a.blur();
        }, 0);
      });
    });
    item.addEventListener('pointerleave', function () {
      item.classList.remove('is-picked');
    }, { passive: true });
    item.addEventListener('focusout', function () {
      window.setTimeout(function () {
        if (!item.contains(doc.activeElement)) item.classList.remove('is-picked');
      }, 0);
    }, { passive: true });
  });

  /* ---------- 03 Channels accordion (deep link aware) ---------- */
  var dirGroups = $$('.dir__group');

  /* v27 — 아코디언·탭 전환으로 슬라이드 높이가 바뀌면 계단 오프셋·목표를 다시 계산 */
  var slideRefreshTimer = 0;
  function scheduleSlideRefresh() {
    window.clearTimeout(slideRefreshTimer);
    slideRefreshTimer = window.setTimeout(function () { if (slideApi) slideApi.refresh(); refreshLayoutCache(); }, 80);
    window.setTimeout(function () { if (slideApi) slideApi.refresh(); refreshLayoutCache(); }, 640);
  }

  function setDirOpen(group, open) {
    if (!group) return;
    var btn = $('.dir__toggle', group);
    var panel = $('.dir__panel', group);
    group.classList.toggle('is-open', open);
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (panel) {
      if (open) panel.removeAttribute('inert');
      else panel.setAttribute('inert', '');
    }
  }

  dirGroups.forEach(function (group) {
    var btn = $('.dir__toggle', group);
    if (!btn) return;
    setDirOpen(group, group.classList.contains('is-open'));
    btn.addEventListener('click', function () {
      setDirOpen(group, !group.classList.contains('is-open'));
      scheduleSlideRefresh();
    });
  });

  function openChannelTarget(hash) {
    var id = (hash || '').replace(/^#/, '');
    if (id.indexOf('ch-') !== 0) return;
    var group = doc.getElementById(id);
    if (group && group.classList.contains('dir__group')) setDirOpen(group, true);
  }
  $$('a[href^="#ch-"]').forEach(function (a) {
    a.addEventListener('click', function () { openChannelTarget(a.getAttribute('href')); });
  });
  window.addEventListener('hashchange', function () { openChannelTarget(location.hash); });
  if (location.hash) openChannelTarget(location.hash);

  /* ---------- Mobile menu ---------- */
  var menuBtn = $('#menuBtn');
  var mobileMenu = $('#mobileMenu');
  var menuOpen = false;

  function setMenu(open) {
    menuOpen = open;
    doc.body.classList.toggle('menu-open', open);
    if (menuBtn) {
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      menuBtn.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
    }
    if (mobileMenu) mobileMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
    doc.body.style.overflow = open ? 'hidden' : '';
  }
  if (menuBtn) {
    menuBtn.addEventListener('click', function () { setMenu(!menuOpen); });
  }
  $$('.mobile-menu a').forEach(function (a) {
    a.addEventListener('click', function () { setMenu(false); });
  });
  doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menuOpen) {
      setMenu(false);
      if (menuBtn) menuBtn.focus();
    }
  });
  window.addEventListener('resize', function () {
    if (window.innerWidth > MOBILE_MAX && menuOpen) setMenu(false);
  }, { passive: true });

  /* ---------- Tilt (CSS variables --rx / --ry) ---------- */
  if (finePointer && !reduceMotion) {
    $$('.tilt').forEach(function (el) {
      var raf = null;
      function onMove(e) {
        var rect = el.getBoundingClientRect();
        var px = (e.clientX - rect.left) / rect.width - 0.5;
        var py = (e.clientY - rect.top) / rect.height - 0.5;
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          el.style.setProperty('--rx', (-py * 5).toFixed(2) + 'deg');
          el.style.setProperty('--ry', (px * 6).toFixed(2) + 'deg');
          el.classList.add('is-tilting');
        });
      }
      function onLeave() {
        if (raf) cancelAnimationFrame(raf);
        el.style.setProperty('--rx', '0deg');
        el.style.setProperty('--ry', '0deg');
        el.classList.remove('is-tilting');
      }
      el.addEventListener('pointermove', onMove, { passive: true });
      el.addEventListener('pointerleave', onLeave, { passive: true });
      el.addEventListener('pointercancel', onLeave, { passive: true });
    });
  }

  /* ---------- Organization explorer (11 tabs, one-line intros) ---------- */
  var dataEl = doc.getElementById('org-data');
  var tabsEl = $('#orgTabs');
  var panelEl = $('#orgPanel');
  var explorerEl = $('.explorer');
  var stageEl = $('#orgStage');
  var orgs = [];
  var tabButtons = [];
  var activeIdx = 0;
  var collapsed = false;
  var swapTimer = null;
  var SWAP_OUT_MS = 180;

  if (dataEl) {
    try {
      var parsed = JSON.parse(dataEl.textContent);
      orgs = Array.isArray(parsed.departments) ? parsed.departments : [];
    } catch (err) {
      orgs = [];
    }
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function renderOrg(org, i) {
    if (!panelEl) return;
    panelEl.setAttribute('aria-labelledby', tabButtons[i].id);
    panelEl.setAttribute('data-ghost', pad2(i + 1));
    panelEl.textContent = '';

    var kicker = doc.createElement('p');
    kicker.className = 'panel__kicker';
    kicker.style.setProperty('--i', 0);
    kicker.textContent = org.kind === 'stage' ? 'STUDIO PIPELINE' : 'STUDIO TEAM';

    var title = doc.createElement('h3');
    title.className = 'panel__title';
    title.style.setProperty('--i', 1);
    var emoji = doc.createElement('span');
    emoji.className = 'emoji';
    emoji.setAttribute('aria-hidden', 'true');
    emoji.textContent = org.emoji;
    var name = doc.createElement('span');
    name.textContent = org.name;
    title.append(emoji, name);

    var en = doc.createElement('p');
    en.className = 'panel__en';
    en.style.setProperty('--i', 2);
    en.textContent = org.en;

    var desc = doc.createElement('p');
    desc.className = 'panel__desc';
    desc.style.setProperty('--i', 3);
    desc.textContent = org.desc;

    panelEl.append(kicker, title, en, desc);
  }

  function syncTabExpanded() {
    var mobile = isMobile();
    tabButtons.forEach(function (b, k) {
      if (mobile) {
        b.setAttribute('aria-expanded', (k === activeIdx && !collapsed) ? 'true' : 'false');
      } else {
        b.removeAttribute('aria-expanded');
      }
    });
  }

  function setCollapsed(next) {
    collapsed = !!next && isMobile();
    if (explorerEl) explorerEl.classList.toggle('is-collapsed', collapsed);
    if (stageEl) {
      if (collapsed) {
        stageEl.setAttribute('inert', '');
        stageEl.setAttribute('aria-hidden', 'true');
      } else {
        stageEl.removeAttribute('inert');
        stageEl.removeAttribute('aria-hidden');
      }
    }
    syncTabExpanded();
    if (slideApi) scheduleSlideRefresh();
  }

  function selectOrg(i, silent) {
    if (i < 0 || i >= orgs.length) return;
    activeIdx = i;
    tabButtons.forEach(function (b, k) {
      var sel = k === i;
      b.setAttribute('aria-selected', sel ? 'true' : 'false');
      b.tabIndex = sel ? 0 : -1;
    });
    syncTabExpanded();

    var org = orgs[i];
    if (!panelEl) return;

    if (silent || reduceMotion) {
      window.clearTimeout(swapTimer);
      panelEl.classList.remove('is-leaving', 'is-swap');
      renderOrg(org, i);
      return;
    }

    /* crossfade out → swap content → stagger in */
    window.clearTimeout(swapTimer);
    panelEl.classList.remove('is-swap');
    panelEl.classList.add('is-leaving');
    swapTimer = window.setTimeout(function () {
      renderOrg(org, i);
      panelEl.classList.remove('is-leaving');
      void panelEl.offsetWidth;
      panelEl.classList.add('is-swap');
      if (slideApi) scheduleSlideRefresh();
    }, SWAP_OUT_MS);
  }

  function onTabClick(i) {
    if (isMobile()) {
      if (i === activeIdx) { setCollapsed(!collapsed); return; }
      if (collapsed) setCollapsed(false);
      selectOrg(i, false);
      return;
    }
    if (i === activeIdx) return;
    selectOrg(i, false);
  }

  function onTabKey(e) {
    var keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'];
    if (keys.indexOf(e.key) === -1) return;
    e.preventDefault();
    var i = activeIdx;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') i = (i + 1) % orgs.length;
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') i = (i - 1 + orgs.length) % orgs.length;
    if (e.key === 'Home') i = 0;
    if (e.key === 'End') i = orgs.length - 1;
    if (collapsed) setCollapsed(false);
    selectOrg(i, false);
    if (tabButtons[i]) tabButtons[i].focus();
  }

  function syncOrientation() {
    var mobile = isMobile();
    if (tabsEl) tabsEl.setAttribute('aria-orientation', mobile ? 'horizontal' : 'vertical');
    if (!mobile && collapsed) setCollapsed(false);
    syncTabExpanded();
  }

  function buildExplorer() {
    if (!tabsEl || !panelEl || !orgs.length) return;
    tabsEl.textContent = '';
    tabButtons = orgs.map(function (org, i) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'org-tab';
      b.id = 'org-tab-' + org.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'orgPanel');
      b.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
      b.tabIndex = i === 0 ? 0 : -1;

      var em = doc.createElement('span');
      em.className = 'org-tab__emoji';
      em.setAttribute('aria-hidden', 'true');
      em.textContent = org.emoji;

      var nm = doc.createElement('span');
      nm.className = 'org-tab__name';
      nm.textContent = org.name;

      var caret = doc.createElement('span');
      caret.className = 'org-tab__caret';
      caret.setAttribute('aria-hidden', 'true');

      b.append(em, nm, caret);
      b.addEventListener('click', function () { onTabClick(i); });
      b.addEventListener('keydown', onTabKey);
      tabsEl.appendChild(b);
      return b;
    });
    syncOrientation();
    window.addEventListener('resize', syncOrientation, { passive: true });
    selectOrg(0, true);
  }

  buildExplorer();

  /* ---------- v28: 레이아웃 캐시 초기화 + resize/load/fonts 갱신 ---------- */
  refreshLayoutCache();
  var cacheResizeTimer = 0;
  window.addEventListener('resize', function () {
    window.clearTimeout(cacheResizeTimer);
    cacheResizeTimer = window.setTimeout(refreshLayoutCache, 220);
  }, { passive: true });
  window.addEventListener('load', function () { refreshLayoutCache(); }, { passive: true });
  if (doc.fonts && doc.fonts.ready && typeof doc.fonts.ready.then === 'function') {
    doc.fonts.ready.then(function () { refreshLayoutCache(); });
  }
})();

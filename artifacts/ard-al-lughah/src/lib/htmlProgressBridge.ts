/**
 * محلل ومراقب التقدم الذكي لدروس HTML والتطبيقات التفاعلية (React / Source Bundles / HTML):
 * 1) قراءة نسبة التقدم الأصلية مباشرة من واجهة الدرس (مثل: "تقدم الدرس: 0%" أو progressbar / aria-valuenow / localStorage)
 * 2) كشف التطبيقات التفاعلية متعددة المراحل (SPA) وعدم إعطاء 100% وهمية في الشاشة الرئيسية
 * 3) تتبع الشرائح، التمارين، الاختبارات، الوسائط، عمق التمرير، وزمن التعلم النشط
 * 4) دعم التكبير/التصغير (ARD_SET_ZOOM) وأنماط القراءة (ARD_SET_THEME)
 */

export type HtmlLessonAnalysis = {
  mode: 'spa' | 'slides' | 'quiz' | 'media' | 'tabs' | 'article';
  label: string;
  slidesCount: number;
  questionsCount: number;
  mediaCount: number;
  estimatedMinutes: number;
};

export function analyzeHtmlStructure(rawHtml: string): HtmlLessonAnalysis {
  const html = String(rawHtml || '');
  const isReactOrSpa =
    /createRoot|ReactDOM|__srcbundle|تقدم الدرس|الحصة الأولى|ابدأ الحصة/i.test(html);
  const slideMatches = html.match(/class=["'][^"']*\b(slide|step|page|screen|card-step)\b[^"']*["']|data-slide=|data-step=/gi) || [];
  const sectionMatches = html.match(/<section\b/gi) || [];
  const tabMatches = html.match(/role=["']tab["']|class=["'][^"']*\b(tab-pane|accordion|faq-item)\b|<details\b/gi) || [];
  const quizMatches = html.match(/type=["']radio["']|data-answer=|class=["'][^"']*\b(question|quiz|mcq|flashcard|exercise)\b/gi) || [];
  const mediaMatches = html.match(/<(video|audio)\b/gi) || [];

  const textOnly = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = textOnly ? textOnly.split(' ').length : 0;
  const estimatedMinutes = Math.max(1, Math.round(wordCount / 140));

  const slidesCount = slideMatches.length > 1 ? slideMatches.length : sectionMatches.length > 1 ? sectionMatches.length : 0;
  const questionsCount = quizMatches.length;
  const mediaCount = mediaMatches.length;

  if (isReactOrSpa) {
    return {
      mode: 'spa',
      label: 'تطبيق درس تفاعلي ذكي',
      slidesCount,
      questionsCount,
      mediaCount,
      estimatedMinutes,
    };
  }
  if (slidesCount > 1) {
    return {
      mode: 'slides',
      label: `عرض تفاعلي (${slidesCount} شرائح${questionsCount ? ` + ${questionsCount} أسئلة` : ''})`,
      slidesCount,
      questionsCount,
      mediaCount,
      estimatedMinutes,
    };
  }
  if (questionsCount >= 2) {
    return {
      mode: 'quiz',
      label: `تدريب وتقييم تفاعلي (${questionsCount} عناصر)`,
      slidesCount,
      questionsCount,
      mediaCount,
      estimatedMinutes,
    };
  }
  if (mediaCount > 0) {
    return {
      mode: 'media',
      label: `درس مرئي/صوتي تفاعلي`,
      slidesCount,
      questionsCount,
      mediaCount,
      estimatedMinutes,
    };
  }
  if (tabMatches.length > 1) {
    return {
      mode: 'tabs',
      label: `محتوى مبوّب (${tabMatches.length} أقسام)`,
      slidesCount: tabMatches.length,
      questionsCount,
      mediaCount,
      estimatedMinutes,
    };
  }
  return {
    mode: 'article',
    label: `درس قرائي (~${estimatedMinutes} د)`,
    slidesCount: 0,
    questionsCount,
    mediaCount,
    estimatedMinutes,
  };
}

export function injectHtmlProgressBridge(
  rawHtml: string,
  lessonId: string,
  initialProgress = 0,
  initialState: Record<string, unknown> = {},
): string {
  if (!rawHtml || typeof rawHtml !== 'string') return rawHtml;
  const safeLessonId = JSON.stringify(String(lessonId || ''));
  const safeInitPct = Math.max(0, Math.min(100, Math.round(Number(initialProgress) || 0)));
  const safeInitState = JSON.stringify(initialState || {});

  const bridgeScript = `
<script data-ard-progress-bridge="1">
(function(){
  if (window.__ardBridgeLoaded) return;
  window.__ardBridgeLoaded = true;
  var LESSON_ID = ${safeLessonId};
  var initState = ${safeInitState};
  var state = {
    mode: String(initState.mode || 'auto'),
    nativeDomPct: null,
    maxScrollPct: Number(initState.maxScrollPct || 0),
    visitedSlides: Array.isArray(initState.visitedSlides) ? initState.visitedSlides.slice() : [],
    totalSlides: Number(initState.totalSlides || 0),
    answeredItems: Array.isArray(initState.answeredItems) ? initState.answeredItems.slice() : [],
    totalQuestions: Number(initState.totalQuestions || 0),
    screenTransitions: Number(initState.screenTransitions || 0),
    interactions: Number(initState.interactions || 0),
    mediaPct: Number(initState.mediaPct || 0),
    activeSeconds: Number(initState.activeSeconds || 0),
    explicitPct: Number(initState.explicitPct || 0),
    quizScore: initState.quizScore != null ? initState.quizScore : null,
    lastSlide: Number(initState.lastSlide || 0),
    minReadSeconds: Number(initState.minReadSeconds || 18),
    isInteractiveApp: false
  };
  var bestPct = ${safeInitPct};
  var completed = bestPct >= 95;
  var lastSentPct = -1;
  var lastSentSec = -1;
  var lastActivityTs = Date.now();
  var lastDomHash = '';
  var lastScrollYPos = 0;
  var lastScrollDir = 'up';

  function touchActivity() { lastActivityTs = Date.now(); }

  // قراءة نسبة التقدم الأصلية إذا كان الدرس يعرضها في الواجهة (مثل "تقدم الدرس: 0%" أو progressbar)
  function readNativeProgressFromDom() {
    try {
      // 1) عناصر progress أو role="progressbar"
      var pb = document.querySelector('progress[value], [role="progressbar"][aria-valuenow]');
      if (pb) {
        var val = Number(pb.getAttribute('value') || pb.getAttribute('aria-valuenow') || 0);
        var max = Number(pb.getAttribute('max') || pb.getAttribute('aria-valuemax') || 100) || 100;
        if (isFinite(val) && max > 0) {
          return Math.max(0, Math.min(100, Math.round((val / max) * 100)));
        }
      }
      // 2) نصوص واضحة مثل "تقدم الدرس: 45%" أو "نسبة التقدم: 50%" أو "الإنجاز: 80%"
      var bodyText = document.body ? (document.body.innerText || '') : '';
      var m = bodyText.match(/(?:تقدم\\s*الدرس|تقدمك|نسبة\\s*التقدم|نسبة\\s*الإنجاز|التقدم|progress)\\s*[:\\-]?\\s*(\\d{1,3})\\s*[%٪]/i);
      if (m && m[1] != null) {
        var n = Number(m[1]);
        if (n >= 0 && n <= 100) return n;
      }
      var m2 = bodyText.match(/(\\d{1,3})\\s*[%٪]\\s*(?:مكتمل|منجز|تقدم)/i);
      if (m2 && m2[1] != null) {
        var n2 = Number(m2[1]);
        if (n2 >= 0 && n2 <= 100) return n2;
      }
    } catch (e) {}
    return null;
  }

  // قراءة عداد الشرائح الصريح مثل "2 / 11" أو "11 / 2" أو "الشريحة 2 من 11"
  function readSlideFractionFromDom() {
    try {
      var nodes = document.querySelectorAll('header, nav, footer, [class*="header"], [class*="progress"], [class*="step"], [class*="slide"], span, div, p');
      for (var i = 0; i < nodes.length && i < 220; i++) {
        var el = nodes[i];
        if (el.children && el.children.length > 3) continue;
        var txt = (el.textContent || '').trim();
        if (!txt || txt.length > 80) continue;
        var m = txt.match(/(?:^|\\s)(\\d{1,2})\\s*\\/\\s*(\\d{1,2})(?:$|\\s)/);
        if (!m) m = txt.match(/(?:الشريحة|الصفحة|الخطوة)?\\s*(\\d{1,2})\\s*(?:من|of)\\s*(\\d{1,2})/i);
        if (m) {
          var a = Number(m[1]);
          var b = Number(m[2]);
          var cur = Math.min(a, b);
          var tot = Math.max(a, b);
          if (cur >= 1 && tot >= 2 && tot <= 60 && cur <= tot) {
            return { current: cur, total: tot };
          }
        }
      }
    } catch (e) {}
    return null;
  }

  // كشف ظهور شهادة إتمام أو رسالة إنهاء الدرس/الاختبار النهائي في الواجهة
  function detectCompletionInDom() {
    try {
      var txt = document.body ? (document.body.innerText || '') : '';
      if (/شهادة\s+(?:احتراف|إتمام|تقدير|تميز)|تحميل\s+الشهادة|أتممت\s+الدرس\s+بنجاح|مبارك\s+إتمام/i.test(txt)) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function detectStructure() {
    var slideFrac = readSlideFractionFromDom();
    if (slideFrac) {
      state.hasHiddenSlidesOrCounter = true;
      state.totalSlides = Math.max(state.totalSlides, slideFrac.total);
      state.lastSlide = slideFrac.current;
      if (state.visitedSlides.indexOf(slideFrac.current) === -1) {
        state.visitedSlides.push(slideFrac.current);
      }
    }
    var slideEls = document.querySelectorAll('.slide, [data-slide], [data-step], .step, .tab-pane, [role="tabpanel"], .card-step');
    if (slideEls.length <= 1) slideEls = document.querySelectorAll('section');
    if (slideEls.length > 1) {
      state.totalSlides = Math.max(state.totalSlides, slideEls.length);
    }

    var qEls = document.querySelectorAll('.question, [data-question], [data-answer], .quiz-item, .flashcard, .exercise');
    var radioGroups = {};
    var radios = document.querySelectorAll('input[type="radio"]');
    for (var r = 0; r < radios.length; r++) {
      var nm = radios[r].getAttribute('name') || ('rg_' + r);
      radioGroups[nm] = true;
    }
    var qCount = Math.max(qEls.length, Object.keys(radioGroups).length);
    if (qCount > 0) state.totalQuestions = Math.max(state.totalQuestions, qCount);

    var buttons = document.querySelectorAll('button, [role="button"]');
    var hasDisabledStage = document.querySelectorAll('button[disabled], [aria-disabled="true"]').length > 0;
    var nativePct = readNativeProgressFromDom();
    if (nativePct !== null) state.nativeDomPct = nativePct;
    state.isInteractiveApp = Boolean(nativePct !== null || hasDisabledStage || buttons.length >= 3 || document.getElementById('root'));

    var textLen = (document.body && document.body.innerText ? document.body.innerText.trim().split(/\s+/).length : 0);
    state.wordCount = textLen;
    var isReadingHeavy = textLen >= 80 && state.totalQuestions < 3 && nativePct === null;
    state.contentKind = isReadingHeavy ? 'reading' : 'interactive';
    state.minReadSeconds = isReadingHeavy
      ? Math.max(20, Math.min(180, Math.round(textLen / 3.5)))
      : Math.max(10, Math.min(45, Math.round(textLen / 4) + (state.totalSlides > 1 ? state.totalSlides * 2 : 0)));

    if (nativePct !== null) state.mode = 'spa';
    else if (state.totalSlides > 1) state.mode = 'slides';
    else if (state.isInteractiveApp) state.mode = 'spa';
    else if (state.totalQuestions >= 2) state.mode = 'quiz';
    else if (document.querySelectorAll('video, audio').length > 0) state.mode = 'media';
    else state.mode = 'article';
  }

  function computePct() {
    if (completed) return 100;
    if (detectCompletionInDom()) {
      bestPct = 100;
      completed = true;
      return 100;
    }
    // إذا كان للدرس مؤشر تقدم أصلي في الواجهة (مثل "تقدم الدرس: 0% -> 50% -> 100%") فهو المرجع الأدق على الإطلاق
    if (state.nativeDomPct !== null) {
      var np = Math.max(bestPct, state.explicitPct || 0, state.nativeDomPct);
      np = Math.max(0, Math.min(100, Math.round(np)));
      if (np > bestPct) bestPct = np;
      if (bestPct >= 95) { bestPct = 100; completed = true; }
      return bestPct;
    }

    var slidePct = state.totalSlides > 1 ? Math.min(100, Math.round((state.visitedSlides.length / state.totalSlides) * 100)) : 0;
    var quizPct = state.totalQuestions > 0 ? Math.min(100, Math.round((state.answeredItems.length / state.totalQuestions) * 100)) : 0;
    var timePct = Math.min(100, Math.round((state.activeSeconds / Math.max(12, state.minReadSeconds)) * 100));
    var scrollPct = Math.min(100, state.maxScrollPct || 0);
    var mediaPct = Math.min(100, state.mediaPct || 0);

    var weighted = 0;
    if (state.mode === 'spa') {
      // تطبيق تفاعلي بدون نص تقدم صريح: يصل إلى 100% عند إنهاء جميع الأسئلة أو ظهور الشهادة
      var navScore = Math.min(75, state.screenTransitions * 15);
      var interScore = Math.min(25, state.interactions * 5);
      var qScore = state.totalQuestions > 0 ? quizPct : 0;
      if (state.totalQuestions > 0 && quizPct >= 100 && (state.screenTransitions >= 2 || scrollPct >= 60)) {
        weighted = 100;
      } else {
        weighted = Math.min(92, Math.round(Math.max(navScore + interScore, qScore * 0.85, scrollPct * 0.5)));
      }
    } else if (state.mode === 'slides') {
      var cov = state.hasHiddenSlidesOrCounter ? slidePct : Math.max(slidePct, scrollPct);
      if (cov >= 95 && timePct >= 85) {
        weighted = 100;
      } else {
        weighted = Math.min(92, Math.round(cov * 0.65 + timePct * 0.35));
      }
    } else if (state.mode === 'quiz') {
      weighted = Math.round(quizPct * 0.65 + Math.max(scrollPct, 20) * 0.2 + timePct * 0.15);
      if (quizPct >= 100 && state.activeSeconds >= 8) weighted = 100;
    } else if (state.mode === 'media') {
      weighted = Math.round(mediaPct * 0.75 + Math.max(scrollPct, timePct) * 0.25);
      if (mediaPct >= 95) weighted = 100;
    } else {
      var docH = Math.max(document.documentElement.scrollHeight || 0, document.body ? document.body.scrollHeight : 0);
      var winH = window.innerHeight || 600;
      if (docH <= winH + 60) {
        weighted = timePct >= 90 ? 100 : Math.min(92, timePct);
      } else {
        if (scrollPct >= 95 && timePct >= 85) {
          weighted = 100;
        } else {
          weighted = Math.min(92, Math.round(scrollPct * 0.65 + timePct * 0.35));
        }
      }
    }

    var p = Math.max(bestPct, state.explicitPct || 0, weighted);
    p = Math.max(0, Math.min(100, Math.round(p)));
    if (p > bestPct) bestPct = p;
    if (bestPct >= 95) {
      bestPct = 100;
      completed = true;
    }
    return bestPct;
  }

  function emit(force) {
    var pct = computePct();
    if (!force && pct === lastSentPct && Math.abs(state.activeSeconds - lastSentSec) < 4) return;
    lastSentPct = pct;
    lastSentSec = state.activeSeconds;
    try {
      window.parent.postMessage({
        type: 'ARD_LESSON_PROGRESS',
        lessonId: LESSON_ID,
        progressPercent: pct,
        completed: completed,
        timeSpentSeconds: state.activeSeconds,
        htmlState: state
      }, '*');
    } catch (e) {}
  }

  window.ArdLesson = {
    getState: function() { return Object.assign({ progressPercent: bestPct, completed: completed }, state); },
    setProgress: function(pct, extra) {
      var n = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      state.explicitPct = Math.max(state.explicitPct || 0, n);
      if (extra && typeof extra === 'object') Object.assign(state, extra);
      if (n >= 95) completed = true;
      emit(true);
    },
    setSlide: function(current, total) {
      var idx = Number(current) || 1;
      if (total) state.totalSlides = Math.max(state.totalSlides, Number(total) || 0);
      state.lastSlide = idx;
      if (state.visitedSlides.indexOf(idx) === -1) state.visitedSlides.push(idx);
      emit(true);
    },
    recordQuiz: function(score, total) {
      state.quizScore = total ? Math.round((Number(score) / Number(total)) * 100) : Number(score);
      state.interactions += 1;
      state.explicitPct = Math.max(state.explicitPct || 0, 100);
      completed = true;
      emit(true);
    },
    complete: function(extra) {
      if (extra && typeof extra === 'object') Object.assign(state, extra);
      state.explicitPct = 100;
      bestPct = 100;
      completed = true;
      emit(true);
    }
  };

  function measureScroll() {
    touchActivity();
    var de = document.documentElement;
    var db = document.body;
    var scrollTop = window.pageYOffset || de.scrollTop || (db && db.scrollTop) || 0;
    var scrollH = Math.max(de.scrollHeight || 0, (db && db.scrollHeight) || 0);
    var clientH = window.innerHeight || de.clientHeight || 600;
    if (scrollH > clientH + 40) {
      var pct = Math.round(((scrollTop + clientH) / scrollH) * 100);
      if (pct > state.maxScrollPct) state.maxScrollPct = Math.min(100, pct);
    }
    var dir = lastScrollDir;
    if (scrollTop <= 18) dir = 'up';
    else if (scrollTop - lastScrollYPos > 24 && scrollTop > 48) dir = 'down';
    else if (lastScrollYPos - scrollTop > 16) dir = 'up';
    if (dir !== lastScrollDir) {
      lastScrollDir = dir;
      try {
        window.parent.postMessage({ type: 'ARD_SCROLL_DIR', lessonId: LESSON_ID, dir: dir, scrollY: scrollTop }, '*');
      } catch (e) {}
    }
    lastScrollYPos = scrollTop;
    var scrollers = document.querySelectorAll('main, .content, .slides, [data-scroll-container]');
    for (var i = 0; i < scrollers.length; i++) {
      var el = scrollers[i];
      if (el.scrollHeight > el.clientHeight + 40) {
        var sp = Math.round(((el.scrollTop + el.clientHeight) / el.scrollHeight) * 100);
        if (sp > state.maxScrollPct) state.maxScrollPct = Math.min(100, sp);
      }
    }
    emit(false);
  }

  function scanSlides() {
    var candidates = document.querySelectorAll('.slide, [data-slide], [data-step], .step, .tab-pane, [role="tabpanel"], .card-step');
    if (candidates.length <= 1) candidates = document.querySelectorAll('section');
    if (candidates.length > 1) {
      state.totalSlides = Math.max(state.totalSlides, candidates.length);
      var hiddenCount = 0;
      for (var i = 0; i < candidates.length; i++) {
        var el = candidates[i];
        var cs = window.getComputedStyle(el);
        var visible = cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
        if (!visible) hiddenCount++;
        var rect = el.getBoundingClientRect();
        // القسم المرئي أو الذي تم تجاوزه بالتمرير للأسفل يُحتسب كمُشاهد
        var inOrPassedView = visible && rect.height > 20 && rect.top < (window.innerHeight || 700) * 0.9;
        if (inOrPassedView || el.classList.contains('active') || el.classList.contains('current') || el.classList.contains('show')) {
          var key = i + 1;
          state.lastSlide = key;
          if (state.visitedSlides.indexOf(key) === -1) state.visitedSlides.push(key);
        }
      }
      if (hiddenCount > 0) state.hasHiddenSlidesOrCounter = true;
    }
    // رصد تغير الشاشات في تطبيقات React / SPA
    var h1 = document.querySelector('h1, h2');
    var domSig = (h1 ? h1.textContent.trim() : '') + '|' + (document.body ? document.body.innerText.length : 0);
    if (lastDomHash && domSig !== lastDomHash) {
      state.screenTransitions += 1;
    }
    lastDomHash = domSig;
  }

  function trackInteractiveTarget(target) {
    if (!target || !target.closest) return;
    var qWrap = target.closest('.question, [data-question], .quiz-item, .flashcard, .exercise, details');
    if (qWrap) {
      var qid = qWrap.getAttribute('data-question') || qWrap.id || ('q_' + Array.prototype.indexOf.call(document.querySelectorAll('.question, [data-question], .quiz-item, .flashcard, .exercise, details'), qWrap));
      if (state.answeredItems.indexOf(qid) === -1) state.answeredItems.push(qid);
    }
    if (target.tagName === 'INPUT' && (target.type === 'radio' || target.type === 'checkbox')) {
      var rname = target.name || target.id || ('inp_' + state.interactions);
      if (state.answeredItems.indexOf(rname) === -1) state.answeredItems.push(rname);
    }
  }

  function bindMedia() {
    var media = document.querySelectorAll('video, audio');
    for (var i = 0; i < media.length; i++) {
      (function(m) {
        if (m.__ardBound) return;
        m.__ardBound = true;
        m.addEventListener('timeupdate', function() {
          touchActivity();
          if (m.duration > 0) {
            var p = Math.round((m.currentTime / m.duration) * 100);
            if (p > state.mediaPct) { state.mediaPct = p; emit(false); }
          }
        });
        m.addEventListener('ended', function() {
          state.mediaPct = 100;
          emit(true);
        });
      })(media[i]);
    }
  }

  window.addEventListener('scroll', measureScroll, { passive: true });
  window.addEventListener('mousemove', touchActivity, { passive: true });
  window.addEventListener('keydown', touchActivity, { passive: true });
  document.addEventListener('click', function(ev) {
    touchActivity();
    state.interactions += 1;
    trackInteractiveTarget(ev.target);
    setTimeout(function() { detectStructure(); scanSlides(); measureScroll(); emit(true); }, 180);
  }, true);
  document.addEventListener('change', function(ev) {
    touchActivity();
    state.interactions += 1;
    trackInteractiveTarget(ev.target);
    setTimeout(function() { detectStructure(); scanSlides(); emit(true); }, 120);
  }, true);

  if (typeof MutationObserver !== 'undefined') {
    var mutTimer = null;
    var mo = new MutationObserver(function() {
      if (mutTimer) return;
      mutTimer = setTimeout(function() {
        mutTimer = null;
        var np = readNativeProgressFromDom();
        if (np !== null && np !== state.nativeDomPct) {
          state.nativeDomPct = np;
          emit(true);
        }
        scanSlides();
      }, 250);
    });
    if (document.body) {
      mo.observe(document.body, { childList: true, characterData: true, attributes: true, subtree: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'aria-valuenow', 'value'] });
    }
  }

  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'ARD_SET_PROGRESS' && typeof d.progress === 'number') {
      window.ArdLesson.setProgress(d.progress, d.state);
    } else if (d.type === 'ARD_SET_ZOOM' && typeof d.zoom === 'number') {
      var z = Math.max(0.7, Math.min(1.6, d.zoom));
      document.documentElement.style.zoom = String(z);
    } else if (d.type === 'ARD_SET_THEME') {
      if (d.theme === 'sepia') {
        document.documentElement.style.filter = 'sepia(0.28) contrast(0.96)';
      } else if (d.theme === 'dark') {
        document.documentElement.style.filter = 'invert(0.92) hue-rotate(180deg)';
      } else {
        document.documentElement.style.filter = '';
      }
    }
  });

  var timer = setInterval(function() {
    if (document.visibilityState === 'visible' && (Date.now() - lastActivityTs < 45000)) {
      state.activeSeconds += 1;
      if (state.activeSeconds % 3 === 0) {
        detectStructure();
        scanSlides();
        measureScroll();
        bindMedia();
        emit(false);
      }
    }
  }, 1000);

  window.addEventListener('pagehide', function() { clearInterval(timer); emit(true); });
  document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'hidden') emit(true);
  });

  function boot() {
    detectStructure();
    scanSlides();
    measureScroll();
    bindMedia();
    emit(true);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    setTimeout(boot, 200);
  }
})();
</script>`;

  if (/<\/body>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/body>/i, `${bridgeScript}\n</body>`);
  }
  return `${rawHtml}\n${bridgeScript}`;
}

/**
 * الجسر الذكي لتتبع علامات وإجابات الاختبارات التفاعلية (HTML / TAR / مواقع):
 * 1) يلتقط الدرجة تلقائياً من DOM أو النصوص العربية/الإنجليزية أو localStorage أو postMessage
 * 2) يراقب كل إجابة يختارها الطالب لحظة بلحظة ويسجل نص السؤال والإجابة المختارة وصحتها والوقت
 * 3) يرسل تقريراً دقيقاً (ARD_EXAM_TELEMETRY و ARD_EXAM_SCORE) إلى النافذة الأب لحفظه للأستاذ.
 */
export type KnownExamQuestion = {
  question: string;
  options?: string[];
  correctAnswer?: number;
};

export function injectExamScoreBridge(
  rawHtml: string,
  examId: string,
  knownQuestions: KnownExamQuestion[] = [],
): string {
  if (!rawHtml || typeof rawHtml !== 'string') return rawHtml;
  const safeExamId = JSON.stringify(String(examId || ''));
  const safeKnownQuestions = JSON.stringify(
    (Array.isArray(knownQuestions) ? knownQuestions : []).slice(0, 100).map((q) => ({
      q: String(q.question || '').slice(0, 400),
      opts: Array.isArray(q.options) ? q.options.map((o) => String(o || '').slice(0, 250)) : [],
      ans: typeof q.correctAnswer === 'number' ? q.correctAnswer : null,
    })),
  );

  const examBridgeScript = `
<script data-ard-exam-bridge="1">
(function(){
  if (window.__ardExamBridgeLoaded) return;
  window.__ardExamBridgeLoaded = true;
  var EXAM_ID = ${safeExamId};
  var KNOWN_QS = ${safeKnownQuestions};
  var lastKey = '';
  var userInteracted = false;
  var startTs = Date.now();
  var tabSwitches = 0;
  var recordedAnswers = {}; // key -> { questionIndex, question, selectedAnswer, selectedOption, correctAnswer, isCorrect, answeredAt }
  var lastTelemetryHash = '';

  function normAr(s) {
    return String(s || '')
      .replace(/[\\u064B-\\u065F\\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\\s\\p{P}]+/gu, ' ')
      .trim()
      .toLowerCase();
  }

  function toLatinDigits(s) {
    return String(s || '').replace(/[\\u0660-\\u0669]/g, function(d) {
      return String(d.charCodeAt(0) - 0x0660);
    }).replace(/[\\u06F0-\\u06F9]/g, function(d) {
      return String(d.charCodeAt(0) - 0x06F0);
    });
  }

  function emitScore(pct, rawScore, maxScore, matchedText, source) {
    var p = Math.max(0, Math.min(100, Math.round(Number(pct))));
    if (!isFinite(p)) return;
    var key = p + '|' + (rawScore || '') + '|' + (maxScore || '');
    if (key === lastKey) return;
    lastKey = key;
    try {
      window.parent.postMessage({
        type: 'ARD_EXAM_SCORE',
        examId: EXAM_ID,
        percentage: p,
        rawScore: rawScore != null ? Number(rawScore) : null,
        maxScore: maxScore != null ? Number(maxScore) : null,
        matchedText: String(matchedText || '').slice(0, 180),
        source: source || 'smart-bridge'
      }, '*');
    } catch (_) {}
  }

  function emitTelemetry(force) {
    try {
      var list = Object.keys(recordedAnswers).map(function(k) { return recordedAnswers[k]; });
      list.sort(function(a, b) { return (a.questionIndex || 0) - (b.questionIndex || 0); });
      var correctCount = list.filter(function(x) { return x.isCorrect === true; }).length;
      var totalQ = Math.max(KNOWN_QS.length || 0, list.length);
      var elapsed = Math.max(1, Math.round((Date.now() - startTs) / 1000));
      var hash = list.length + ':' + correctCount + ':' + tabSwitches + ':' + list.map(function(x){ return x.selectedAnswer + ':' + x.isCorrect; }).join('|');
      if (!force && hash === lastTelemetryHash) return;
      lastTelemetryHash = hash;
      window.parent.postMessage({
        type: 'ARD_EXAM_TELEMETRY',
        examId: EXAM_ID,
        answerDetails: list,
        answeredCount: list.length,
        totalQuestions: totalQ,
        correctCount: correctCount,
        elapsedSeconds: elapsed,
        tabSwitches: tabSwitches
      }, '*');
    } catch (_) {}
  }

  function findQuestionContext(target) {
    var cur = target;
    var depth = 0;
    while (cur && cur !== document.body && depth < 10) {
      var cls = String(cur.className || '');
      if (/question|quiz-item|q-card|question-card|card|exercise|step|slide|fieldset/i.test(cls) || cur.tagName === 'FIELDSET' || cur.hasAttribute('data-question')) {
        var head = cur.querySelector('h1,h2,h3,h4,legend,.question-text,.q-text,[data-question-text],p');
        if (head && head !== target && !head.contains(target)) {
          var ht = (head.innerText || head.textContent || '').trim();
          if (ht && ht.length >= 4 && ht.length <= 400) return { container: cur, questionText: ht };
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    // Fallback: search visible headings in document
    var hs = document.querySelectorAll('h1,h2,h3,h4,.question-text,.q-text,legend');
    for (var i = hs.length - 1; i >= 0; i--) {
      var h = hs[i];
      if (!h.offsetParent) continue;
      var t = (h.innerText || h.textContent || '').trim();
      if (t && t.length >= 6 && t.length <= 350 && !/^(الاختبار|التقييم|النتيجة|مرحبا)/.test(t)) {
        return { container: h.parentElement || document.body, questionText: t };
      }
    }
    return { container: target.parentElement || document.body, questionText: '' };
  }

  function detectDomCorrectness(el, container) {
    var checkEl = function(node) {
      if (!node) return null;
      var cls = String(node.className || '') + ' ' + String(node.getAttribute && (node.getAttribute('data-status') || node.getAttribute('data-correct') || '') || '');
      if (/\\b(correct|right|is-correct|success|valid|bg-green|text-green)\\b|true/i.test(cls)) return true;
      if (/\\b(wrong|incorrect|error|invalid|fail|bg-red|text-red)\\b|false/i.test(cls)) return false;
      var txt = (node.innerText || node.textContent || '').trim();
      if (/✓|✔|إجابة صحيحة|أحسنت|صحيح!/i.test(txt)) return true;
      if (/✗|✘|إجابة خاطئة|خطأ!/i.test(txt)) return false;
      return null;
    };
    var r = checkEl(el);
    if (r !== null) return r;
    if (container) {
      var fb = container.querySelector('.feedback,.result,.explanation,.msg,[class*="feedback"],[class*="result"]');
      if (fb) {
        var r2 = checkEl(fb);
        if (r2 !== null) return r2;
      }
    }
    return null;
  }

  function matchKnownQuestion(qText, selText) {
    if (!KNOWN_QS.length) return null;
    var nq = normAr(qText);
    var ns = normAr(selText);
    for (var i = 0; i < KNOWN_QS.length; i++) {
      var kq = KNOWN_QS[i];
      var nkq = normAr(kq.q);
      if (nq && nkq && (nq.indexOf(nkq) !== -1 || nkq.indexOf(nq) !== -1)) {
        var optIdx = -1;
        for (var j = 0; j < kq.opts.length; j++) {
          var no = normAr(kq.opts[j]);
          if (no && (ns === no || ns.indexOf(no) !== -1 || no.indexOf(ns) !== -1)) {
            optIdx = j;
            break;
          }
        }
        var correctTxt = (kq.ans != null && kq.opts[kq.ans]) ? kq.opts[kq.ans] : null;
        return {
          index: i + 1,
          question: kq.q,
          optIdx: optIdx >= 0 ? optIdx : null,
          correctAnswer: correctTxt,
          isCorrect: (optIdx >= 0 && kq.ans != null) ? (optIdx === kq.ans) : null
        };
      }
    }
    // Fallback: match by option text alone if question header wasn't captured
    if (ns && ns.length >= 2) {
      for (var i2 = 0; i2 < KNOWN_QS.length; i2++) {
        var kq2 = KNOWN_QS[i2];
        for (var j2 = 0; j2 < kq2.opts.length; j2++) {
          var no2 = normAr(kq2.opts[j2]);
          if (no2 && no2 === ns) {
            var correctTxt2 = (kq2.ans != null && kq2.opts[kq2.ans]) ? kq2.opts[kq2.ans] : null;
            return {
              index: i2 + 1,
              question: kq2.q,
              optIdx: j2,
              correctAnswer: correctTxt2,
              isCorrect: kq2.ans != null ? (j2 === kq2.ans) : null
            };
          }
        }
      }
    }
    return null;
  }

  function isControlOrNavText(raw) {
    var noEmoji = String(raw || '')
      .replace(/[\\u{1F300}-\\u{1FAFF}\\u2600-\\u27BF⬅️➡️⬆️⬇️◀️▶️🔄🔊🔇🔉🔈]/gu, ' ')
      .replace(/\\s+/g, ' ')
      .trim();
    if (!noEmoji) return true;
    return /^(?:السؤال\\s+التالي|السؤال\\s+السابق|التالي|السابق|تخطي|أكمل|متابعة|ابدأ|ابدا|بدء\\s*الاختبار|انطلق(?:\\s+في\\s+الأعماق)?|هيا\\s+نبدأ|إنهاء|تسليم|اعتماد|إغلاق|رجوع|عودة|تحقق|تأكيد|عرض\\s+النتيجة(?:\\s+النهائية)?|النتيجة\\s+النهائية|خوض\\s+مرة\\s+أخرى|إعادة\\s+المحاولة|إعادة\\s+الاختبار|أعد\\s+الاختبار|حاول\\s+مجدداً|مرة\\s+أخرى|الصوت\\s*:.*|تلميح|مساعدة|next|prev|previous|skip|continue|start|begin|submit|finish|result|show\\s+result|retry|try\\s+again|restart|close|back|check|confirm|sound|mute|audio|hint)$/i.test(noEmoji);
  }

  function recordInteraction(target) {
    try {
      if (!target || !target.closest) return;
      var optEl = target.closest(
        'label, button, [role="radio"], [role="option"], [role="button"], .option, .opt, .choice, .answer, .quiz-option, .option-btn, .choice-btn, .answer-btn, .card-option, [data-option], [data-choice], [data-answer], [data-idx], [data-index], [onclick], input[type="radio"], input[type="checkbox"], input[type="text"], textarea, select, li'
      );
      if (!optEl) return;
      if (optEl.closest && optEl.closest('header, nav, footer, .nav-buttons, .audio-toggle, .sound-toggle, #start-screen, #result-screen, .start-screen, .result-screen')) return;
      var selText = '';
      if (optEl.tagName === 'INPUT' && (optEl.type === 'radio' || optEl.type === 'checkbox')) {
        var lbl = optEl.id ? document.querySelector('label[for="' + optEl.id + '"]') : optEl.closest('label');
        selText = lbl ? (lbl.innerText || lbl.textContent || '') : (optEl.value || '');
      } else if (optEl.tagName === 'INPUT' || optEl.tagName === 'TEXTAREA') {
        selText = optEl.value || '';
      } else if (optEl.tagName === 'SELECT') {
        selText = optEl.options && optEl.selectedIndex >= 0 ? optEl.options[optEl.selectedIndex].text : optEl.value;
      } else {
        selText = optEl.innerText || optEl.textContent || '';
      }
      selText = String(selText || '').replace(/\\s+/g, ' ').trim();
      if (!selText || selText.length > 260) return;
      if (isControlOrNavText(selText)) return;
      // تجاهل نقر الحاوية الكبيرة إذا كان بداخلها عدة خيارات
      if (optEl.querySelectorAll && optEl.querySelectorAll('button, input, .option, .choice, li').length > 1) return;

      var ctx = findQuestionContext(optEl);
      var cleanSel = selText.replace(/^(?:[أبجدهـ]|\\d{1,2})(?:\\s*[).\\-:]|\\s+)\\s*/, '').trim() || selText;
      var matched = matchKnownQuestion(ctx.questionText, cleanSel) || matchKnownQuestion(ctx.questionText, selText);

      // إذا كانت لدينا أسئلة معروفة ولم يتطابق النقر مع أي سؤال أو خيار معروف وكان زر تحكم منفرد، نتجاهله
      if (KNOWN_QS.length && !matched) {
        var isFormInput = optEl.tagName === 'INPUT' || optEl.tagName === 'SELECT' || optEl.tagName === 'TEXTAREA' || optEl.tagName === 'LABEL';
        var sibs = optEl.parentElement ? optEl.parentElement.querySelectorAll('button, .option, .choice, .answer, [role="radio"], [role="option"], li') : [];
        if (!isFormInput && (!sibs || sibs.length < 2)) return;
      }

      var qKey = matched ? ('kq_' + matched.index) : (ctx.questionText ? ('dq_' + normAr(ctx.questionText).slice(0, 60)) : ('opt_' + Object.keys(recordedAnswers).length));
      // لا نسمح أبداً لزر غير معروف بالكتابة فوق إجابة معروفة مسجلة لنفس السؤال
      if (recordedAnswers[qKey] && recordedAnswers[qKey].selectedOption != null && (!matched || matched.optIdx == null)) return;

      var qIdx = matched ? matched.index : (recordedAnswers[qKey] ? recordedAnswers[qKey].questionIndex : Object.keys(recordedAnswers).length + 1);
      var qLabel = matched ? matched.question : (ctx.questionText || ('سؤال ' + qIdx));

      var updateRecord = function() {
        var domCorrect = detectDomCorrectness(optEl, ctx.container);
        var isCorrect = domCorrect !== null ? domCorrect : (matched ? matched.isCorrect : null);
        recordedAnswers[qKey] = {
          questionIndex: qIdx,
          question: qLabel,
          selectedAnswer: selText,
          selectedOption: matched ? matched.optIdx : null,
          correctAnswer: matched ? matched.correctAnswer : null,
          isCorrect: isCorrect,
          answeredAt: new Date().toISOString()
        };
        emitTelemetry(true);
      };
      updateRecord();
      setTimeout(updateRecord, 180);
      setTimeout(updateRecord, 500);
    } catch (_) {}
  }

  function parseScoreFromText(text, requireKeyword) {
    var clean = toLatinDigits(text).replace(/\\s+/g, ' ').trim();
    if (!clean || clean.length > 500) return null;
    var hasKw = /(النتيجة|الدرجة|العلامة|درجتك|نسبتك|تقييمك|حصلت على|مجموعك|إجابات صحيحة|صحيحة|score|grade|result|points|marks|total)/i.test(clean);
    if (requireKeyword && !hasKw) return null;

    var frac = clean.match(/(\\d+(?:\\.\\d+)?)\\s*(?:\\/|من|out of|of)\\s*(\\d+(?:\\.\\d+)?)/i);
    if (frac) {
      var a = parseFloat(frac[1]);
      var b = parseFloat(frac[2]);
      if (b > 0 && a >= 0 && a <= b * 1.5) {
        var pct = Math.min(100, Math.round((a / b) * 100));
        return { pct: pct, raw: a, max: b, matched: frac[0] };
      }
    }

    var pctMatch = clean.match(/(\\d+(?:\\.\\d+)?)\\s*%/);
    if (pctMatch) {
      var val = parseFloat(pctMatch[1]);
      if (val >= 0 && val <= 100) {
        return { pct: Math.round(val), raw: val, max: 100, matched: pctMatch[0] };
      }
    }

    if (hasKw) {
      var numMatch = clean.match(/(?:النتيجة|الدرجة|العلامة|درجتك|نسبتك|score|grade|result)\\s*[:：\\-]?\\s*(\\d+(?:\\.\\d+)?)/i);
      if (numMatch) {
        var v = parseFloat(numMatch[1]);
        if (v >= 0 && v <= 100) {
          return { pct: Math.round(v), raw: v, max: 100, matched: numMatch[0] };
        }
      }
    }
    return null;
  }

  function scanDom() {
    try {
      if (window.ARD_EXAM_RESULT && typeof window.ARD_EXAM_RESULT === 'object') {
        var r = window.ARD_EXAM_RESULT;
        var p = r.percentage != null ? Number(r.percentage) : (r.maxScore > 0 ? (Number(r.score) / Number(r.maxScore)) * 100 : Number(r.score));
        if (isFinite(p)) emitScore(p, r.score, r.maxScore, 'ARD_EXAM_RESULT', 'explicit-var');
      }

      if (!userInteracted) return;

      var attrEls = document.querySelectorAll('[data-score],[data-result],[data-grade],[data-percentage]');
      for (var i = 0; i < attrEls.length; i++) {
        var el = attrEls[i];
        var dp = el.getAttribute('data-percentage');
        var ds = el.getAttribute('data-score') || el.getAttribute('data-grade') || el.getAttribute('data-result');
        var dm = el.getAttribute('data-max') || el.getAttribute('data-total');
        if (dp != null && isFinite(Number(dp))) {
          emitScore(Number(dp), ds, dm || 100, 'data-percentage', 'data-attr');
          return;
        }
        if (ds != null) {
          var parsedAttr = parseScoreFromText(ds + (dm ? '/' + dm : ''), false);
          if (parsedAttr) {
            emitScore(parsedAttr.pct, parsedAttr.raw, parsedAttr.max, parsedAttr.matched, 'data-attr');
            return;
          }
          if (isFinite(Number(ds)) && Number(ds) >= 0 && Number(ds) <= 100 && userInteracted) {
            var maxN = dm && Number(dm) > 0 ? Number(dm) : 100;
            emitScore((Number(ds) / maxN) * 100, Number(ds), maxN, 'data-score=' + ds, 'data-attr');
            return;
          }
        }
      }

      var sels = '.score,#score,.result,#result,.grade,#grade,.final-score,.quiz-result,[class*="score"],[class*="result"],[id*="score"],[id*="result"],[class*="grade"],[class*="mark"]';
      var nodes = document.querySelectorAll(sels);
      for (var j = 0; j < nodes.length; j++) {
        var node = nodes[j];
        if (!node || !node.offsetParent && node.style && node.style.display === 'none') continue;
        var txt = (node.innerText || node.textContent || '').trim();
        if (!txt) continue;
        var parsed = parseScoreFromText(txt, false);
        if (parsed && userInteracted) {
          emitScore(parsed.pct, parsed.raw, parsed.max, txt, 'dom-selector');
          return;
        }
      }

      if (userInteracted && document.body) {
        var blocks = document.body.querySelectorAll('h1,h2,h3,p,div,span');
        for (var k = 0; k < Math.min(blocks.length, 300); k++) {
          var b = blocks[k];
          if (b.children.length > 4) continue;
          var bt = (b.innerText || '').trim();
          if (!bt || bt.length > 220) continue;
          var p2 = parseScoreFromText(bt, true);
          if (p2) {
            emitScore(p2.pct, p2.raw, p2.max, bt, 'smart-text');
            return;
          }
        }
      }
    } catch (_) {}
  }

  try {
    var origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = function(k, v) {
      origSetItem.apply(this, arguments);
      if (/score|result|grade|mark|quiz|exam/i.test(String(k || ''))) {
        var p = parseScoreFromText(String(v || ''), false);
        if (p) emitScore(p.pct, p.raw, p.max, k + '=' + v, 'storage');
        else if (isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100 && userInteracted) {
          emitScore(Number(v), Number(v), 100, k + '=' + v, 'storage');
        }
      }
    };
  } catch (_) {}

  document.addEventListener('click', function(ev) { userInteracted = true; recordInteraction(ev.target); setTimeout(scanDom, 250); setTimeout(scanDom, 900); }, true);
  document.addEventListener('submit', function() { userInteracted = true; emitTelemetry(true); setTimeout(scanDom, 250); setTimeout(scanDom, 900); }, true);
  document.addEventListener('change', function(ev) { userInteracted = true; recordInteraction(ev.target); setTimeout(scanDom, 250); }, true);
  document.addEventListener('visibilitychange', function() {
    if (document.hidden) { tabSwitches++; emitTelemetry(true); }
  });

  if (typeof MutationObserver !== 'undefined') {
    var mo = new MutationObserver(function() { setTimeout(scanDom, 150); });
    if (document.documentElement) {
      mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
  }

  window.addEventListener('message', function(ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'ARD_SET_ZOOM') {
      document.documentElement.style.zoom = String(d.zoom || 1);
    } else if (d.type === 'ARD_SET_THEME') {
      document.documentElement.setAttribute('data-ard-theme', String(d.theme || 'light'));
    }
  });

  setInterval(function() { scanDom(); emitTelemetry(false); }, 1000);
})();
</script>`;

  if (/<\/body>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/body>/i, `${examBridgeScript}\n</body>`);
  }
  return `${rawHtml}\n${examBridgeScript}`;
}

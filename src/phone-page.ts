/** The page served to the phone by the plugin's local HTTP server.
 *
 * Everything it needs is in this file: no external scripts, fonts, styles or
 * network requests. It only talks to the computer it was served from.
 * Keep it plain text: no backticks, no "${" sequence and no backslash escape,
 * so the build can extract the literal unchanged. */

export const PHONE_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#09090b">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Phone Pen">
<title>Phone Pen</title>
<style>
  :root { color-scheme: dark; --bg: #09090b; --card: #111114; --card-2: #17171b; --fg: #fafafa; --muted: #a1a1aa;
    --border: #27272a; --ok: #22c55e; --warn: #f59e0b; --danger: #ef4444;
    --font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--fg); font: 14px/1.4 var(--font); }
  body { display: flex; flex-direction: column; height: 100vh; height: 100dvh; overflow: hidden;
    overscroll-behavior: none; user-select: none; -webkit-user-select: none; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex: none;
    padding: 10px 14px; padding-top: calc(10px + env(safe-area-inset-top)); background: var(--card); border-bottom: 1px solid var(--border); }
  .brand { font-size: 13px; font-weight: 600; letter-spacing: .01em; }
  .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: 999px;
    padding: 3px 10px; font-size: 12px; color: var(--muted); white-space: nowrap; }
  .pill .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--warn); flex: none; }
  .pill[data-state="open"] .dot { background: var(--ok); }
  .pill[data-state="closed"] .dot { background: var(--danger); }
  .stage { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 10px; position: relative; }
  #pad { display: block; background: #ffffff; border-radius: 6px; box-shadow: 0 8px 28px rgba(0, 0, 0, .45);
    touch-action: none; cursor: crosshair; width: 100%; max-width: 100%; max-height: 100%; }
  .tools { flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 10px;
    padding-bottom: calc(8px + env(safe-area-inset-bottom)); background: var(--card); border-top: 1px solid var(--border); }
  .tools[hidden], .ended[hidden], .toast[hidden] { display: none; }
  .seg { display: flex; gap: 4px; flex: none; }
  .tb { min-height: 40px; padding: 0 11px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-2);
    color: var(--fg); font: inherit; font-size: 13px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; }
  .tb[aria-pressed="true"] { background: var(--fg); color: var(--bg); border-color: var(--fg); }
  .tb.icon { padding: 0 10px; flex: none; }
  .tb svg, .send svg { width: 18px; height: 18px; flex: none; }
  .send { margin-left: auto; min-height: 40px; padding: 0 14px; border: 0; border-radius: 8px; background: var(--fg); color: var(--bg);
    font: inherit; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; white-space: nowrap; }
  .send:disabled { opacity: .55; }
  .tb:focus-visible, .send:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
  .ended { position: fixed; inset: 0; z-index: 5; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 8px; padding: 28px; text-align: center; background: rgba(9, 9, 11, .95); }
  .ended h1 { margin: 0; font-size: 18px; font-weight: 600; }
  .ended p { margin: 0; max-width: 30rem; color: var(--muted); font-size: 13px; }
  .toast { position: fixed; left: 50%; bottom: 78px; transform: translateX(-50%); z-index: 6; max-width: calc(100vw - 32px);
    padding: 8px 14px; border-radius: 999px; background: var(--fg); color: var(--bg); font-size: 13px; font-weight: 600;
    text-align: center; pointer-events: none; }
  @media (max-width: 420px) {
    .tb span { display: none; }
    .tb { padding: 0 10px; }
    .send { padding: 0 11px; }
  }
</style>
</head>
<body>
<header class="bar">
  <span class="brand">Phone Pen</span>
  <span id="status" class="pill" data-state="connecting" role="status"><span class="dot"></span><span id="statusText">Connecting…</span></span>
</header>
<main id="stage" class="stage">
  <canvas id="pad" aria-label="Drawing canvas"></canvas>
</main>
<footer id="tools" class="tools" hidden>
  <div class="seg" role="group" aria-label="Tool">
    <button id="penBtn" class="tb" type="button" aria-pressed="true" aria-label="Pen" title="Pen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 21h8"/><path d="m15 5 4 4"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg><span>Pen</span></button>
    <button id="eraBtn" class="tb" type="button" aria-pressed="false" aria-label="Eraser" title="Eraser"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 13 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-9 9H7l-3-3a3 3 0 0 1 0-4Z"/><path d="m9 8 7 7M11 20h10"/></svg><span>Eraser</span></button>
  </div>
  <button id="undoBtn" class="tb icon" type="button" aria-label="Undo" title="Undo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h6M3 10V4M3 10a9 9 0 1 1 2 9"/></svg></button>
  <button id="clearBtn" class="tb icon" type="button" aria-label="Clear" title="Clear"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/></svg></button>
  <button id="sendBtn" class="send" type="button" aria-label="Insert drawing" title="Send this drawing to your computer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg><span id="sendLabel">Insert drawing</span></button>
</footer>
<div id="ended" class="ended" hidden>
  <h1 id="endedTitle">Session ended</h1>
  <p id="endedText">Scan the new QR code shown in LearnHarness on your computer to draw again.</p>
</div>
<div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
<script>
(function(){
  "use strict";
  function $(id){ return document.getElementById(id); }
  var pad = $("pad"), stage = $("stage"), tools = $("tools"), statusEl = $("status"), statusText = $("statusText");
  var endedEl = $("ended"), endedTitle = $("endedTitle"), endedText = $("endedText"), toast = $("toast");
  var sendBtn = $("sendBtn"), sendLabel = $("sendLabel");

  // The drawing board has a fixed logical size; the screen only scales it.
  // That keeps strokes intact through rotation and gives every exported PNG
  // the same crisp resolution (4:3, 1600 x 1200).
  var W = 1600, H = 1200;
  var sid = "";
  try { sid = new URLSearchParams(location.search).get("s") || ""; } catch (err) { sid = ""; }
  var validSid = /^[0-9a-f]{32}$/.test(sid);
  var api = "/api/session/" + sid + "/";

  pad.width = W; pad.height = H;
  var ctx = pad.getContext("2d");
  var strokes = [], current = null, activeId = null, tool = "pen";
  var ended = false, sending = false, toastTimer = null;
  var previewBusy = false, previewPending = false, previewTimer = null, previewQueuedAt = 0, lastPreviewAt = 0;
  var retryTimer = null, statusTimer = null, wakeLock = null;

  function setStatus(state, text){
    statusEl.dataset.state = state;
    statusText.textContent = text;
  }
  function showEnded(title, text){
    ended = true; endedTitle.textContent = title; endedText.textContent = text; endedEl.hidden = false;
    tools.hidden = true;
    setStatus("closed", "Disconnected");
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
  }
  function toastShow(text, ms){
    toast.textContent = text; toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toast.hidden = true; }, ms || 1800);
  }
  function updateSendBtn(){
    sendBtn.disabled = sending || ended || strokes.length === 0 && !current;
    sendLabel.textContent = sending ? "Sending…" : "Insert drawing";
  }

  function layout(){
    var aw = stage.clientWidth - 20, ah = stage.clientHeight - 20;
    if (aw < 40 || ah < 40) return;
    var w = Math.min(aw, ah * 4 / 3);
    var h = w * 3 / 4;
    pad.style.width = Math.floor(w) + "px";
    pad.style.height = Math.floor(h) + "px";
  }

  function paintStroke(s){
    var pts = s.points;
    if (!pts.length) return;
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (pts.length === 1){
      ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, Math.max(pts[0].w, 1) / 2, 0, 6.283185307); ctx.fill(); return;
    }
    if (pts.length === 2){
      ctx.beginPath(); ctx.lineWidth = (pts[0].w + pts[1].w) / 2;
      ctx.moveTo(pts[0].x, pts[0].y); ctx.lineTo(pts[1].x, pts[1].y); ctx.stroke(); return;
    }
    var i, p, prev, next;
    ctx.beginPath(); ctx.lineWidth = pts[0].w; ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2); ctx.stroke();
    for (i = 1; i < pts.length - 1; i++){
      p = pts[i]; prev = pts[i - 1]; next = pts[i + 1];
      ctx.beginPath(); ctx.lineWidth = p.w;
      ctx.moveTo((prev.x + p.x) / 2, (prev.y + p.y) / 2);
      ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
      ctx.stroke();
    }
    p = pts[pts.length - 1]; prev = pts[pts.length - 2];
    ctx.beginPath(); ctx.lineWidth = (prev.w + p.w) / 2;
    ctx.moveTo((prev.x + p.x) / 2, (prev.y + p.y) / 2); ctx.lineTo(p.x, p.y); ctx.stroke();
  }
  function paintAll(){
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    for (var i = 0; i < strokes.length; i++) paintStroke(strokes[i]);
    if (current) paintStroke(current);
  }
  var drawQueued = false;
  function scheduleDraw(){
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(function(){ drawQueued = false; paintAll(); });
  }

  function pointFrom(e){
    var r = pad.getBoundingClientRect();
    if (!r.width || !r.height) return { x: 0, y: 0, w: 4.6 };
    var x = ((e.clientX - r.left) / r.width) * W;
    var y = ((e.clientY - r.top) / r.height) * H;
    if (x < 0) x = 0; if (x > W) x = W;
    if (y < 0) y = 0; if (y > H) y = H;
    var w = tool === "eraser" ? 34 : ((e.pointerType === "pen" && e.pressure > 0) ? 2.5 + 6 * e.pressure : 4.6);
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, w: Math.round(w * 10) / 10 };
  }

  pad.addEventListener("pointerdown", function(e){
    if (ended || sending) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (activeId !== null) return;
    activeId = e.pointerId;
    try { pad.setPointerCapture(e.pointerId); } catch (err) {}
    current = { tool: tool, color: tool === "eraser" ? "#ffffff" : "#111114", points: [pointFrom(e)] };
    e.preventDefault();
    updateSendBtn();
    scheduleDraw();
  });
  pad.addEventListener("pointermove", function(e){
    if (activeId !== e.pointerId || !current) return;
    e.preventDefault();
    var list = null;
    try { if (typeof e.getCoalescedEvents === "function") list = e.getCoalescedEvents(); } catch (err) { list = null; }
    if (list && list.length){ for (var i = 0; i < list.length; i++) current.points.push(pointFrom(list[i])); }
    else current.points.push(pointFrom(e));
    scheduleDraw();
    schedulePreview(420);
  });
  function finishStroke(e){
    if (activeId !== e.pointerId || !current) return;
    current.points.push(pointFrom(e));
    var done = current;
    current = null; activeId = null;
    strokes.push(done);
    updateSendBtn();
    scheduleDraw();
    schedulePreview(0);
  }
  pad.addEventListener("pointerup", finishStroke);
  pad.addEventListener("pointercancel", function(e){
    if (activeId !== e.pointerId) return;
    current = null; activeId = null; updateSendBtn(); scheduleDraw();
  });

  // --- Live preview (small JPEG sent to the panel while drawing) -------------
  var prevCanvas = document.createElement("canvas");
  prevCanvas.width = 400; prevCanvas.height = 300;
  var prevCtx = prevCanvas.getContext("2d");
  function postPreview(){
    if (ended || !validSid) return;
    previewTimer = null;
    if (previewBusy){ previewPending = true; return; }
    if (!isConnected()) return;
    previewBusy = true; lastPreviewAt = Date.now();
    try {
      prevCtx.setTransform(1, 0, 0, 1, 0, 0);
      prevCtx.globalCompositeOperation = "copy";
      prevCtx.drawImage(pad, 0, 0, prevCanvas.width, prevCanvas.height);
    } catch (err) { previewBusy = false; return; }
    prevCanvas.toBlob(function(blob){
      if (!blob){ previewBusy = false; return; }
      fetch(api + "preview", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob })
        .then(function(){ previewBusy = false; afterPreview(); }, function(){ previewBusy = false; afterPreview(); });
    }, "image/jpeg", 0.72);
  }
  function afterPreview(){
    if (previewPending){ previewPending = false; schedulePreview(0); }
  }
  function schedulePreview(delay){
    if (ended || !validSid) return;
    var now = Date.now();
    var due = Math.max(now + (delay || 0), lastPreviewAt + 450);
    previewQueuedAt = due;
    if (previewTimer) return;
    previewTimer = setTimeout(postPreview, Math.max(0, due - now));
  }

  // --- Connection with the computer -----------------------------------------
  function deviceName(){
    var ua = navigator.userAgent || "";
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/iPad/i.test(ua)) return "iPad";
    if (/Android/i.test(ua)) return "Android phone";
    if (/Macintosh/i.test(ua)) return "Mac";
    if (/Windows/i.test(ua)) return "Windows";
    return "Phone";
  }
  function isConnected(){ return statusEl.dataset.state === "open"; }

  function keepAwake(){
    try {
      if (!navigator.wakeLock || !navigator.wakeLock.request) return;
      navigator.wakeLock.request("screen").then(function(lock){ wakeLock = lock; }, function(){});
    } catch (err) {}
  }

  function markConnected(){
    if (ended || isConnected()) return;
    setStatus("open", "Connected");
    tools.hidden = false;
    layout();
    keepAwake();
    updateSendBtn();
    if (statusTimer) clearInterval(statusTimer);
    statusTimer = setInterval(function(){
      fetch(api + "status", { cache: "no-store" }).then(function(r){
        if (r.status === 410) showEnded("Session ended", "Scan the new QR code shown in LearnHarness on your computer to draw again.");
      }, function(){ /* transient network blip: keep trying */ });
    }, 4000);
  }

  function attemptHello(){
    if (ended || !validSid) return;
    retryTimer = null;
    setStatus("connecting", "Connecting…");
    fetch(api + "hello", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: deviceName() }) })
      .then(function(r){
        if (r.status === 410 || r.status === 404){ showEnded("Session ended", "Scan the new QR code shown in LearnHarness on your computer to draw again."); return; }
        if (!r.ok) throw new Error("hello failed");
        markConnected();
        schedulePreview(0);
      }, function(){
        setStatus("connecting", "Looking for your computer…");
        retryTimer = setTimeout(attemptHello, 1500);
      });
  }

  // --- Toolbar ---------------------------------------------------------------
  function setTool(next){
    tool = next;
    $("penBtn").setAttribute("aria-pressed", String(next === "pen"));
    $("eraBtn").setAttribute("aria-pressed", String(next === "eraser"));
    if (current){ current = null; activeId = null; scheduleDraw(); }
  }
  $("penBtn").addEventListener("click", function(){ setTool("pen"); });
  $("eraBtn").addEventListener("click", function(){ setTool("eraser"); });
  $("undoBtn").addEventListener("click", function(){
    if (ended || sending || !strokes.length) return;
    strokes.pop(); scheduleDraw(); schedulePreview(0); updateSendBtn();
  });
  $("clearBtn").addEventListener("click", function(){
    if (ended || sending || (!strokes.length && !current)) return;
    strokes = []; current = null; activeId = null;
    scheduleDraw(); schedulePreview(0); updateSendBtn();
  });

  function clearBoard(){
    // Called after Insert: do not post an empty preview, the panel already
    // knows the board was cleared. The next stroke sends a fresh preview.
    strokes = []; current = null; activeId = null;
    paintAll(); updateSendBtn();
  }

  function sendDrawing(){
    if (ended || sending) return;
    if (!strokes.length && !current){ toastShow("Draw something first."); return; }
    if (current){ strokes.push(current); current = null; activeId = null; }
    paintAll();
    sending = true; updateSendBtn();
    pad.toBlob(function(blob){
      if (!blob){ sending = false; updateSendBtn(); toastShow("Could not prepare the drawing. Try again."); return; }
      fetch(api + "image", { method: "POST", headers: { "Content-Type": "image/png" }, body: blob })
        .then(function(r){
          sending = false;
          if (r.status === 410 || r.status === 404){
            updateSendBtn();
            showEnded("Session ended", "Your drawing was not sent because this session ended. Scan the new QR code in LearnHarness to draw again.");
            return;
          }
          if (!r.ok) throw new Error("send failed");
          clearBoard();
          toastShow("Drawing sent to your computer.", 2200);
        }, function(){
          sending = false;
          updateSendBtn();
          toastShow("Could not reach your computer. Keep this page open on the same Wi-Fi and try again.", 3200);
        });
    }, "image/png");
  }
  sendBtn.addEventListener("click", sendDrawing);

  // --- Lifecycle -------------------------------------------------------------
  window.addEventListener("resize", layout);
  window.addEventListener("orientationchange", function(){ setTimeout(layout, 250); });
  document.addEventListener("visibilitychange", function(){
    if (!document.hidden && isConnected()){ keepAwake(); attemptHelloIfDropped(); }
  });
  function attemptHelloIfDropped(){
    if (!ended && validSid && !isConnected() && !retryTimer) attemptHello();
  }
  window.addEventListener("pagehide", function(){
    if (ended || !validSid) return;
    try { navigator.sendBeacon(api + "leave"); } catch (err) {}
  });

  // --- Boot ------------------------------------------------------------------
  layout();
  paintAll();
  updateSendBtn();
  if (!validSid){
    showEnded("Open the code on your computer", "Point your phone camera at the QR code shown in the Phone Pen panel in LearnHarness.");
  } else {
    attemptHello();
  }
})();
</script>
</body>
</html>
`;

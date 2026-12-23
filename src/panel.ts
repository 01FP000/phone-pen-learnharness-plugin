import type { PluginFrontendContext, PluginSidePanelContext } from "learnharness-plugin-api";
import { describeProblem, type Problem } from "./messages.ts";
import {
  base64ToBytes, parsePoll, parseSessionOpen, type PhoneStatus, type PollResult, type SessionOpenResult,
} from "./protocol.ts";
import type { PendingDrawings } from "./pending.ts";

export interface PanelHost {
  ctx: PluginFrontendContext;
  pending: PendingDrawings;
  /** Render a LAN link as a QR code (PNG data URL). */
  renderQr(text: string): Promise<string>;
  seen(sessionId: string): void;
}

type Mode = "idle" | "code" | "ended";

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

const STATUS_TEXT: Record<PhoneStatus, string> = {
  waiting: "Waiting for your phone…",
  connected: "Phone connected",
  disconnected: "Phone disconnected — waiting for it to come back…",
  ended: "Session ended",
};

/** One mount per panel opening. Returns cleanup; all child UI is scoped to the mount signal. */
export function mountPanel(container: HTMLElement, context: PluginSidePanelContext, host: PanelHost): () => void {
  const { ctx, pending } = host, signal = context.signal;
  const sessionId = context.surface === "session" ? context.sessionId : undefined;
  if (sessionId) host.seen(sessionId);

  let disposed = false, mode: Mode = "idle";
  let active: { id: string; url: string; localOnly: boolean; expiresAt: number } | undefined;
  let imagesSeen = 0, previewVersion = 0, status: PhoneStatus = "waiting";
  let pollScope = new AbortController();
  const previews = new Map<number, string>();

  const root = node("div", "phone-pen-panel");
  root.append(node("h2", "phone-pen-title", "Draw with your phone"));
  const alert = node("div", "phone-pen-alert"); alert.setAttribute("role", "alert"); alert.hidden = true;
  const notice = node("p", "phone-pen-notice"); notice.setAttribute("role", "status"); notice.hidden = true;
  const stage = node("div", "phone-pen-stage");
  const tray = node("section", "phone-pen-tray");
  const foot = node("p", "phone-pen-foot");
  root.append(alert, notice, stage, tray, foot);
  container.append(root);

  const stageScope = new AbortController();
  let alertScope = new AbortController(), trayScope = new AbortController();
  const scope = (extra?: AbortSignal) => ({ signal: extra ? AbortSignal.any([signal, extra]) : AbortSignal.any([signal, stageScope.signal]) });

  // --- Stage: three views, one visible at a time -----------------------------
  const idle = node("div", "phone-pen-idle");
  idle.append(node("p", "phone-pen-note",
    "Press Show QR code, scan it with your phone's camera and draw there. Then press Insert drawing on the phone: the drawing arrives here and is attached to your next answer. No app to install, no account, no API key."));
  const showSlot = node("span");
  ctx.ui.mountButton(showSlot, { label: "Show QR code", onClick: () => { void startSession(); } }, scope());

  const codeView = node("div", "phone-pen-code");
  const qrImg = node("img", "phone-pen-qr");
  qrImg.alt = "QR code to open the drawing page on your phone"; qrImg.hidden = true;
  const qrLink = node("code", "phone-pen-qr-link");
  const localWarn = node("p", "phone-pen-note phone-pen-warn");
  localWarn.textContent = "No Wi-Fi network was found, so this code only works on this computer.";
  localWarn.hidden = true;
  const statusRow = node("p", "phone-pen-status"); statusRow.setAttribute("role", "status");
  const statusDot = node("span", "phone-pen-dot");
  const statusText = node("span", "phone-pen-status-text");
  statusRow.append(statusDot, statusText);
  const previewWrap = node("div", "phone-pen-preview-wrap"); previewWrap.hidden = true;
  const previewImg = node("img", "phone-pen-preview"); previewImg.alt = "Latest strokes on the phone, live";
  previewWrap.append(previewImg, node("span", "phone-pen-preview-label", "Live from the phone"));
  const steps = node("ol", "phone-pen-steps");
  for (const text of [
    "Keep the phone on the same Wi-Fi as this computer.",
    "Scan the code with the phone's camera.",
    "Draw on the phone, then press Insert drawing there.",
  ]) steps.append(node("li", undefined, text));
  const linkRow = node("div", "phone-pen-link-row");
  const copySlot = node("span");
  ctx.ui.mountButton(copySlot, { label: "Copy link", variant: "outline", size: "sm", title: "Copy the phone link; open it in your phone's browser if the camera cannot scan the code",
    onClick: () => { void copyLink(); } }, scope());
  linkRow.append(qrLink, copySlot);
  const newSlot = node("span");
  ctx.ui.mountButton(newSlot, { label: "New code", variant: "outline", size: "sm", title: "Start a fresh phone session with a new QR code", onClick: () => { void startSession(); } }, scope());
  codeView.append(qrImg, linkRow, localWarn, statusRow, previewWrap, steps, newSlot);

  /** Copy the session link for phones that cannot scan the code (e.g. the camera is busy). */
  async function copyLink(): Promise<void> {
    if (disposed || !active) return;
    const text = active.url;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showNotice("Link copied. Paste it into your phone's browser if the camera cannot scan the code.");
        return;
      }
    } catch { /* clipboard blocked: try the selection fallback below */ }
    try {
      const area = node("textarea");
      area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
      document.body.append(area); area.select();
      const copied = typeof document.execCommand === "function" && document.execCommand("copy");
      area.remove();
      if (copied) {
        showNotice("Link copied. Paste it into your phone's browser if the camera cannot scan the code.");
        return;
      }
    } catch { /* fall through to the manual hint */ }
    showNotice("Copy the link under the QR code into your phone's browser (it only works on the same Wi-Fi).");
  }

  const ended = node("div", "phone-pen-ended"); ended.hidden = true;
  ended.append(node("p", "phone-pen-note", "This phone session has ended. Show a new QR code to draw again."));
  const againSlot = node("span");
  ctx.ui.mountButton(againSlot, { label: "New code", variant: "outline", size: "sm", onClick: () => { void startSession(); } }, scope());
  ended.append(againSlot);

  const noSession = node("p", "phone-pen-note", "Open a lesson or a practice session to draw an answer with your phone.");
  stage.append(idle, codeView, ended, noSession);
  idle.append(showSlot);

  // --- Tray: drawings waiting to be attached ---------------------------------
  function renderTray(): void {
    trayScope.abort(); trayScope = new AbortController();
    const drawings = sessionId ? pending.list(sessionId) : [];
    for (const [id, url] of previews) if (!drawings.some(drawing => drawing.id === id)) { URL.revokeObjectURL(url); previews.delete(id); }
    tray.replaceChildren();
    tray.hidden = !sessionId;
    if (!sessionId) return;
    tray.dataset.count = String(drawings.length);
    tray.append(node("h3", "phone-pen-subtitle", "Ready to send"));
    if (!drawings.length) {
      tray.append(node("p", "phone-pen-note", "Nothing waiting. Draw on your phone and press Insert drawing there to attach it to your next answer."));
      return;
    }
    tray.append(node("p", "phone-pen-note", drawings.length === 1
      ? "This drawing will be attached to the next thing you send in this session."
      : `These ${drawings.length} drawings will be attached to the next thing you send in this session.`));
    const list = node("ul", "phone-pen-drawings");
    drawings.forEach((drawing, index) => {
      let url = previews.get(drawing.id);
      if (!url) { url = URL.createObjectURL(new Blob([drawing.png as BlobPart], { type: "image/png" })); previews.set(drawing.id, url); }
      const item = node("li", "phone-pen-drawing"), image = node("img");
      image.src = url; image.alt = `Drawing ${index + 1} of ${drawings.length}, not sent yet`;
      const slot = node("span");
      item.append(image, slot); list.append(item);
      ctx.ui.mountButton(slot, { label: "Remove", variant: "ghost", size: "xs", title: "Remove this drawing; it will not be sent",
        onClick: () => { if (sessionId) pending.remove(sessionId, drawing.id); } }, { signal: AbortSignal.any([signal, trayScope.signal]) });
    });
    tray.append(list);
  }

  // --- Notices and problems --------------------------------------------------
  function showNotice(text: string): void { if (disposed) return; notice.textContent = text; notice.hidden = false; }
  function clearNotice(): void { notice.hidden = true; notice.textContent = ""; }

  function showProblem(problem: Problem, retry?: () => void): void {
    if (disposed) return;
    alertScope.abort(); alertScope = new AbortController();
    alert.replaceChildren(node("p", undefined, problem.message));
    if (retry) {
      const slot = node("span"); alert.append(slot);
      ctx.ui.mountButton(slot, { label: "Try again", size: "sm", title: "Start the phone session again", onClick: retry },
        { signal: AbortSignal.any([signal, alertScope.signal]) });
    }
    alert.dataset.code = problem.code;
    alert.hidden = false;
  }
  function clearProblem(): void { alertScope.abort(); alert.hidden = true; alert.replaceChildren(); delete alert.dataset.code; }

  // --- Views -----------------------------------------------------------------
  function setMode(next: Mode): void {
    if (disposed) return;
    mode = next;
    stage.dataset.mode = next;
    const hasSession = !!sessionId;
    noSession.hidden = hasSession;
    idle.hidden = !hasSession || next !== "idle";
    codeView.hidden = next !== "code";
    ended.hidden = next !== "ended";
    if (!hasSession) { foot.textContent = ""; return; }
    foot.textContent = "Works on your local Wi-Fi only: no account, no API key, nothing leaves your network.";
  }

  function setStatus(next: PhoneStatus): void {
    status = next;
    statusRow.dataset.state = next;
    statusText.textContent = STATUS_TEXT[next];
  }

  // --- Session flow ----------------------------------------------------------
  async function startSession(): Promise<void> {
    if (disposed || !sessionId) return;
    pollScope.abort(); pollScope = new AbortController();
    const previous = active;
    active = undefined;
    clearProblem(); clearNotice();
    if (previous) void ctx.call("session-close", { id: previous.id }).catch(() => {});
    showPreview(null); previewVersion = 0; imagesSeen = 0;
    qrImg.hidden = true; qrImg.removeAttribute("src"); qrLink.textContent = "";
    setMode("idle");
    let result: SessionOpenResult;
    try { result = parseSessionOpen(await ctx.call("session-open")); }
    catch { result = { ok: false, code: "server_failed" }; }
    if (disposed || pollScope.signal.aborted) {
      if (result.ok) void ctx.call("session-close", { id: result.id }).catch(() => {});
      return;
    }
    if (!result.ok) {
      setMode("idle");
      showProblem(describeProblem(result.code), () => { void startSession(); });
      return;
    }
    active = { id: result.id, url: result.url, localOnly: result.localOnly, expiresAt: result.expiresAt };
    imagesSeen = 0; previewVersion = 0; showPreview(null);
    setStatus("waiting");
    localWarn.hidden = !result.localOnly;
    qrLink.textContent = result.url;
    setMode("code");
    try {
      const image = await host.renderQr(result.url);
      if (!disposed && active?.id === result.id) { qrImg.src = image; qrImg.hidden = false; }
    } catch { /* the link below the code still works */ }
    void pollLoop(result.id, pollScope.signal);
  }

  function showPreview(preview: { mime: string; data: string } | null): void {
    if (preview) {
      previewImg.src = `data:${preview.mime};base64,${preview.data}`;
      previewWrap.hidden = false;
    } else {
      previewImg.removeAttribute("src");
      previewWrap.hidden = true;
    }
  }

  function endSession(): void {
    active = undefined;
    setMode("ended");
  }

  function applyPoll(result: PollResult): void {
    if (result.status === "ended") { endSession(); return; }
    setStatus(result.status);
    if (result.preview) {
      previewVersion = result.preview.version;
      showPreview(result.preview);
    }
    if (result.images.length && sessionId) {
      for (const image of result.images) {
        try {
          const bytes = base64ToBytes(image.data);
          pending.add(sessionId, bytes, image.width, image.height);
        } catch (error) {
          showProblem({ code: "not_queued", fix: "none", message: error instanceof Error ? error.message : "The drawing could not be attached." });
        }
      }
      imagesSeen = result.imageCount;
      previewVersion = result.previewVersion;
      // The phone clears its board after Insert, so the old live preview no longer applies.
      showPreview(null);
    }
  }

  async function pollLoop(id: string, scopeSignal: AbortSignal): Promise<void> {
    while (!disposed && !scopeSignal.aborted && active?.id === id) {
      let result: PollResult;
      try {
        result = parsePoll(await ctx.call("session-poll", { id, imagesSeen, previewVersion, wait: 15_000 }));
      } catch {
        if (disposed || scopeSignal.aborted || active?.id !== id) return;
        // A dropped poll is usually a reload in LearnHarness: try once more before giving up.
        try { await new Promise(resolve => setTimeout(resolve, 600)); } catch { /* ignore */ }
        if (disposed || scopeSignal.aborted || active?.id !== id) return;
        try { result = parsePoll(await ctx.call("session-poll", { id, imagesSeen, previewVersion, wait: 0 })); }
        catch {
          if (disposed || scopeSignal.aborted || active?.id !== id) return;
          showProblem(describeProblem("poll_failed"), () => { void startSession(); });
          return;
        }
      }
      if (disposed || scopeSignal.aborted || active?.id !== id) return;
      applyPoll(result);
    }
  }

  // --- Boot ------------------------------------------------------------------
  const offPending = pending.subscribe(() => { if (!disposed) renderTray(); });
  setMode("idle");
  renderTray();
  if (sessionId) void startSession();

  return () => {
    if (disposed) return;
    disposed = true;
    offPending();
    pollScope.abort(); stageScope.abort(); trayScope.abort(); alertScope.abort();
    const closing = active;
    active = undefined;
    if (closing) void ctx.call("session-close", { id: closing.id }).catch(() => {});
    for (const url of previews.values()) URL.revokeObjectURL(url);
    previews.clear();
    root.remove();
  };
}

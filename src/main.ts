import type { PluginAction, PluginFrontendContext } from "learnharness-plugin-api";
import QRCode from "qrcode";
import { mountPanel, type PanelHost } from "./panel.ts";
import { PendingDrawings } from "./pending.ts";
import { mountSettings } from "./settings-view.ts";
import { createInterceptor } from "./interceptor.ts";

/** Render the LAN link as a QR code (dark modules on white so any phone camera reads it). */
function renderQr(text: string): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width: 480, errorCorrectionLevel: "M", color: { dark: "#09090bff", light: "#ffffffff" } });
}

export function activate(ctx: PluginFrontendContext): () => void {
  let disposed = false;
  const cleanups: (() => void)[] = [];
  const live = () => !disposed && !ctx.signal.aborted;

  // Insert on the phone only stages a drawing here. It reaches LearnHarness
  // when the learner submits, through the native submission.
  const pending = new PendingDrawings(() => { if (live()) { ctx.refreshActions(); ctx.refreshSubmissions(); } });

  const pageSessions = new Map<string, string>();
  const panelHost: PanelHost = {
    ctx, pending, renderQr,
    seen(sessionId) { pageSessions.set(ctx.app.pathname(), sessionId); },
  };

  const panel = ctx.registerSidePanel({
    id: "phone-pen", title: "Phone Pen",
    mount: (container, context) => mountPanel(container, context, panelHost),
  });
  cleanups.push(() => panel.dispose());

  const action: PluginAction = {
    id: "draw-with-phone",
    // Unbound by default; learners can assign a key in Keyboard settings.
    shortcut: { scope: { sessions: ["teaching", "practice"] } },
    get name() {
      const sessionId = pageSessions.get(ctx.app.pathname());
      const waiting = sessionId ? pending.count(sessionId) : 0;
      return waiting ? `Draw with your phone (${waiting} ready)` : "Draw with your phone";
    },
    run(context) {
      if (context.surface !== "session") return;
      pageSessions.set(ctx.app.pathname(), context.sessionId);
      panel.open(context.surfaceTarget);
    },
  };
  cleanups.push(ctx.registerAction(action));
  cleanups.push(ctx.placeAction({ id: "session-draw-with-phone", actionId: "draw-with-phone", location: "top-bar", sessions: ["teaching", "practice"] }));

  cleanups.push(ctx.registerSubmissionInterceptor(createInterceptor(pending, live)));
  cleanups.push(ctx.registerSettings((container, signal) => mountSettings(container, signal)));

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.splice(0)) cleanup();
    pending.dispose();
    pageSessions.clear();
  };
  ctx.cleanup(dispose);
  return dispose;
}

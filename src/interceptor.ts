import type { PluginSubmissionInterceptor } from "learnharness-plugin-api";
import type { PendingDrawings } from "./pending.ts";
import { appendDrawings } from "./submission.ts";

/** Attach waiting phone drawings to the learner's next submission in that session.
 * Drawings are cleared only by the host's acknowledged acceptance of that attempt:
 * a failed, cancelled or refused submission keeps them waiting. */
export function createInterceptor(pending: PendingDrawings, live: () => boolean = () => true): PluginSubmissionInterceptor {
  return {
    id: "phone-drawing", priority: 0,
    hasPendingInput(target) {
      if (!pending.count(target.sessionId)) return false;
      // A drawing alone can be a message, working, or a written answer. It cannot
      // stand in for a selection or for another plugin's editor value.
      return target.type === "text" || target.type === "thinking" || (target.type === "answer" && target.question.mode === "text");
    },
    intercept(input, context) {
      context.signal.throwIfAborted();
      const captured = pending.capture(context.sessionId);
      if (!captured.ids.length) return;
      context.onAccepted(() => { if (live()) pending.accepted(captured); });
      return appendDrawings(input, captured.images);
    },
  };
}

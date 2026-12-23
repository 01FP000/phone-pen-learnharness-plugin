/** Plain-language wording for everything that can stop a local phone session.
 * Raw error text is never shown to the learner. */

export interface Problem {
  code: string;
  /** One or two plain sentences: what happened and what to do next. */
  message: string;
  /** Where the fix lives, so the panel can offer the right button. */
  fix: "retry" | "none";
}

export function describeProblem(code: string): Problem {
  switch (code) {
    case "server_failed":
      return { code, fix: "retry", message: "Phone Pen could not start its local connection. Check that nothing blocks local network access and try again." };
    case "page_missing":
      return { code, fix: "none", message: "The phone page is missing from this Phone Pen build. Reinstall the plugin and restart LearnHarness." };
    case "backend_unreachable":
      return { code, fix: "retry", message: "Phone Pen could not reach LearnHarness on this computer. Check that LearnHarness is still running and try again." };
    case "session_ended":
      return { code, fix: "retry", message: "This phone session has ended. Press New code to show a new QR code." };
    case "not_queued":
      return { code, fix: "none", message: "The drawing could not be attached." };
    case "insert_failed":
      return { code, fix: "none", message: "The drawing could not be inserted. Check that the phone is still connected and try again." };
    case "poll_failed":
      return { code, fix: "retry", message: "Phone Pen lost contact with its local connection. Press New code to try again." };
    default:
      return { code, fix: "retry", message: "Something went wrong with the phone session. Press New code and try again." };
  }
}

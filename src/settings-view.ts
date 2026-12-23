import type { PluginFrontendContext, PluginSettingsSchema } from "learnharness-plugin-api";

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** The plugin's Settings page: nothing to configure, and no account to create.
 * It states plainly how the phone reaches the computer and what leaves it. */
export function mountSettings(container: HTMLElement, _signal: AbortSignal): () => void {
  const root = node("div", "phone-pen-settings");

  const intro = node("section", "phone-pen-settings-section");
  intro.append(node("h3", "phone-pen-subtitle", "No account, no API key"));
  intro.append(node("p", "phone-pen-note",
    "Phone Pen works entirely on your own computer and Wi-Fi network. There is nothing to sign up for, no key to paste, no session limit and no internet connection is used. Your drawings go straight from the phone to LearnHarness."));

  const steps = node("ol", "phone-pen-settings-steps");
  for (const text of [
    "Connect the phone and the computer to the same Wi-Fi network.",
    "In a lesson or practice session, press Draw with your phone in the top bar.",
    "Scan the QR code with the phone's camera, sketch on the phone and press Insert drawing there.",
    "The drawing appears under Ready to send in the panel and is attached to your next submission.",
  ]) steps.append(node("li", undefined, text));

  const network = node("section", "phone-pen-settings-section");
  network.append(node("h3", "phone-pen-subtitle", "Network and privacy"));
  const list = node("ul", "phone-pen-settings-list");
  for (const text of [
    "The computer runs a small web page on a random local port while the panel is open; the QR code carries a random one-time link for this session.",
    "Only devices on the same local network that have that link can send drawings; nothing is sent to any external service.",
    "If Windows asks whether to allow LearnHarness through the firewall, allow it on Private networks (the Wi-Fi you are using at home).",
    "Phone Pen writes no files and keeps drawings in memory until you send or remove them.",
  ]) list.append(node("li", undefined, text));
  network.append(list);

  root.append(intro, steps, network);
  container.append(root);
  return () => { root.remove(); };
}

/** Kept for the settings host type: this page needs no backend calls. */
export type SettingsHost = { ctx?: PluginFrontendContext; rows?: PluginSettingsSchema["rows"] };

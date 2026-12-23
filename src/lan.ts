import dgram from "node:dgram";
import { networkInterfaces } from "node:os";

type InterfaceMap = ReturnType<typeof networkInterfaces>;

/** Adapters that never reach a phone on the same Wi-Fi, even when they report
 *  a private-looking IPv4 address (Hyper-V switches use 172.16/12). */
const VIRTUAL_ADAPTER = /(vEthernet|Hyper-V|VirtualBox|VMware|vmnet|WSL|Loopback|Bluetooth|ZeroTier|Tailscale|Docker|podman|Wintun|WireGuard|TAP-|Teredo|isatap)/i;
const PHYSICAL_HINT = /(wi-?fi|wlan|wireless|ethernet|en\d|eth\d)/i;

export function isPrivateIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const a = parts[0]!, b = parts[1]!;
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function lanScore(address: string, adapter: string): number {
  let score = 0;
  if (address.startsWith("192.168.")) score += 30;
  else if (address.startsWith("10.")) score += 20;
  else if (isPrivateIpv4(address)) score += 8; // 172.16/12 is also where VM switches live
  else score -= 20;
  if (VIRTUAL_ADAPTER.test(adapter)) score -= 40;
  if (PHYSICAL_HINT.test(adapter)) score += 5;
  return score;
}

/** Usable non-internal IPv4 LAN addresses, best candidate first. Link-local
 *  (169.254.x) and loopback addresses can never host the phone page. */
export function orderedLanAddresses(interfaces: InterfaceMap = networkInterfaces()): string[] {
  const entries: { address: string; score: number }[] = [];
  for (const [adapter, list] of Object.entries(interfaces)) for (const entry of list ?? []) {
    if (entry.family !== "IPv4" || entry.internal) continue;
    if (entry.address.startsWith("169.254.") || entry.address === "0.0.0.0") continue;
    entries.push({ address: entry.address, score: lanScore(entry.address, adapter) });
  }
  entries.sort((a, b) => b.score - a.score);
  return [...new Set(entries.map(entry => entry.address))];
}

/** Local address the OS routes an Internet-bound UDP socket through. UDP
 *  connect sends no packet; it only asks the routing table, which points at
 *  the adapter that actually shares the network (Wi-Fi/Ethernet) instead of
 *  the first enumerated interface (often a Hyper-V switch). */
export function defaultRouteAddress(): Promise<string | undefined> {
  return new Promise(resolve => {
    let settled = false;
    const socket = dgram.createSocket("udp4");
    const finish = (value?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(); } catch { /* already closed */ }
      resolve(value);
    };
    const timer = setTimeout(() => finish(), 400);
    (timer as unknown as { unref?: () => void }).unref?.();
    socket.once("error", () => finish());
    try {
      socket.connect(9, "198.51.100.1", () => {
        try {
          const { address } = socket.address();
          finish(isPrivateIpv4(address) ? address : undefined);
        } catch { finish(); }
      });
    } catch { finish(); }
  });
}

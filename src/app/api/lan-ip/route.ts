import os from "os";
import { NextResponse } from "next/server";

function getPreferredLanIp(): string | null {
  const interfaces = os.networkInterfaces();
  const candidates: { address: string; priority: number }[] = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    const lower = name.toLowerCase();
    // Skip virtual/VPN adapters when choosing the Wi-Fi LAN IP
    const isVirtual =
      lower.includes("radmin") ||
      lower.includes("warp") ||
      lower.includes("cloudflare") ||
      lower.includes("vethernet") ||
      lower.includes("vmware") ||
      lower.includes("virtualbox") ||
      lower.includes("docker") ||
      lower.includes("loopback");

    for (const iface of list) {
      if (iface.family !== "IPv4" || iface.internal) continue;
      const addr = iface.address;
      if (addr.startsWith("169.254.")) continue;

      let priority = 50;
      if (!isVirtual && (lower.includes("wi-fi") || lower.includes("wifi") || lower.includes("wlan"))) {
        priority = 1;
      } else if (!isVirtual && addr.startsWith("192.168.")) {
        priority = 2;
      } else if (!isVirtual && addr.startsWith("10.")) {
        priority = 3;
      } else if (!isVirtual && /^172\.(1[6-9]|2\d|3[01])\./.test(addr)) {
        priority = 4;
      } else if (isVirtual) {
        priority = 99;
      }

      candidates.push({ address: addr, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? null;
}

export async function GET() {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ ip: getPreferredLanIp() });
}

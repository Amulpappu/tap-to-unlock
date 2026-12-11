"use client";

import { useMemo } from "react";
import { QRCodeSVG } from "qrcode.react";

export interface StudentRecord {
  id: string;
  name: string;
  rtc: string;
  photo: string;
}

export const PASS_QR_URL = "https://tap-to-unlock-sigma.vercel.app/join";

// Deterministic subtle binary digits scattered across the dark card background
const BINARY_POINTS = Array.from({ length: 130 }, (_, i) => {
  const x = ((i * 73 + 19) % 94) + 3;
  const y = ((i * 41 + 11) % 94) + 3;
  const bit = (i * 17 + 3) % 2 === 0 ? "0" : "1";
  const opacity = 0.05 + ((i * 13) % 7) * 0.016;
  return { x, y, bit, opacity };
});

export function CyberBShieldSvg({ className = "h-16 w-16" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 132"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="CYBER-B Emblem"
    >
      {/* White geometric shield */}
      <path
        d="M60 6L108 24V64C108 94 87 115 60 126C33 115 12 94 12 64V24L60 6Z"
        fill="#F4F8FB"
      />
      {/* Subtle inner cyan shield outline */}
      <path
        d="M60 14L100 29V63C100 88 82 106 60 116C38 106 20 88 20 63V29L60 14Z"
        stroke="#00C8FF"
        strokeWidth="2.2"
        strokeOpacity="0.65"
      />
      {/* Orange corner circuit nodes */}
      <circle cx="60" cy="14" r="3.2" fill="#FF8C24" />
      <circle cx="100" cy="60" r="3.2" fill="#FF8C24" />
      <circle cx="20" cy="60" r="3.2" fill="#FF8C24" />
      <circle cx="60" cy="116" r="3.2" fill="#FF8C24" />

      {/* Circuit-style cyan letter B */}
      <path
        d="M40 34H67C77 34 83 40 83 49C83 55 79 60 73 62C80 64 85 70 85 78C85 88 78 94 67 94H40V34Z"
        stroke="#00C8FF"
        strokeWidth="4.5"
        strokeLinejoin="round"
        fill="#E8F8FF"
      />
      <path
        d="M48 42H65C71 42 74 45 74 50C74 55 71 58 65 58H48V42Z"
        stroke="#00C8FF"
        strokeWidth="2.5"
        fill="#FFFFFF"
      />
      <path
        d="M48 66H66C72 66 76 70 76 76C76 82 72 86 66 86H48V66Z"
        stroke="#00C8FF"
        strokeWidth="2.5"
        fill="#FFFFFF"
      />

      {/* Orange keyhole inside the B */}
      <circle cx="61" cy="56" r="7.5" fill="#FFF7EE" stroke="#FF8C24" strokeWidth="3.2" />
      <path
        d="M56.5 62L54 81H68L65.5 62"
        fill="#FFF7EE"
        stroke="#FF8C24"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface CyberBPassCardProps {
  student: StudentRecord;
  qrContainerRef?: React.RefObject<HTMLDivElement | null>;
}

export function CyberBPassCard({
  student,
  qrContainerRef,
}: CyberBPassCardProps) {
  // Auto-scale name font size slightly for long names so it always fits cleanly on 1 line
  const nameFontSize = useMemo(() => {
    const len = student.name.length;
    if (len >= 19) return "clamp(17px, 4.3vw, 22px)";
    if (len >= 14) return "clamp(20px, 5vw, 26px)";
    return "clamp(24px, 6vw, 31px)";
  }, [student.name]);

  return (
    <div
      className="relative mx-auto flex w-full max-w-[400px] select-none flex-col justify-between overflow-hidden rounded-[22px] border-[2.5px] border-[#00d4ff] bg-[#090e14] px-6 pb-5 pt-5 shadow-[0_0_24px_rgba(0,212,255,0.34),inset_0_0_20px_rgba(0,212,255,0.1)]"
      style={{ aspectRatio: "2 / 3" }}
    >
      {/* Subtle scattered binary background inside card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden font-mono text-[10px] text-[#3fb950]"
      >
        {BINARY_POINTS.map((pt, idx) => (
          <span
            key={idx}
            className="absolute"
            style={{
              left: `${pt.x}%`,
              top: `${pt.y}%`,
              opacity: pt.opacity,
            }}
          >
            {pt.bit}
          </span>
        ))}
      </div>

      {/* TOP: Shield + CYBER-B + Department + Campus */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <CyberBShieldSvg className="h-[58px] w-[54px] drop-shadow-[0_0_10px_rgba(0,212,255,0.35)]" />

        <p
          className="mt-1 text-[17px] font-extrabold tracking-[0.14em] text-white"
          style={{ fontFamily: "var(--font-orbitron), sans-serif" }}
        >
          CYBER-B
        </p>
        <p
          className="mt-1 text-[11.5px] font-semibold tracking-[0.07em] text-[#eef4fa]"
          style={{ fontFamily: "var(--font-orbitron), sans-serif" }}
        >
          B.E. CSE (CYBER SECURITY) - SECTION B
        </p>
        <p
          className="mt-0.5 text-[10px] font-medium tracking-[0.2em] text-[#7d8c9d]"
          style={{ fontFamily: "var(--font-orbitron), sans-serif" }}
        >
          RATHINAM TECHNICAL CAMPUS
        </p>
      </div>

      {/* CENTER: Glowing Cyan Portrait Photo Frame */}
      <div className="relative z-10 my-2.5 flex justify-center">
        <div
          className="overflow-hidden rounded-[14px] border-[3px] border-[#00d4ff] bg-white shadow-[0_0_22px_rgba(0,212,255,0.45)]"
          style={{ width: "48%", aspectRatio: "3 / 3.55" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={student.photo}
            alt={student.name}
            className="h-full w-full object-cover object-top"
          />
        </div>
      </div>

      {/* IDENTITY: Orbitron Name + Monospace Cyan RTC + Access Level */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <h2
          className="w-full truncate font-extrabold uppercase tracking-[0.1em] text-white"
          style={{
            fontFamily: "var(--font-orbitron), sans-serif",
            fontSize: nameFontSize,
            lineHeight: 1.15,
          }}
        >
          {student.name}
        </h2>

        {student.rtc ? (
          <p className="mt-1 font-mono text-[17px] font-bold tracking-[0.15em] text-[#00d4ff]">
            {student.rtc}
          </p>
        ) : (
          <p className="mt-1 font-mono text-[13px] font-bold tracking-[0.18em] text-[#00d4ff]">
            CYBER-B // SPECIAL PASS
          </p>
        )}

        <p className="mt-1 font-mono text-[9.5px] font-medium tracking-[0.08em] text-[#7d8c9d]">
          ACCESS LEVEL: STUDENT &nbsp;//&nbsp; SESSION 2026-27
        </p>
      </div>

      {/* LOWER QR + STATUS ROW */}
      <div className="relative z-10 mt-2.5 flex items-center gap-4 px-1">
        <div
          ref={qrContainerRef}
          className="shrink-0 rounded-[4px] border-[2px] border-[#00d4ff] bg-[#090e14] p-2 shadow-[0_0_12px_rgba(0,212,255,0.28)]"
        >
          <QRCodeSVG
            value={PASS_QR_URL}
            size={84}
            level="M"
            includeMargin={false}
            bgColor="#090e14"
            fgColor="#ffffff"
          />
        </div>

        <div className="flex min-w-0 flex-col justify-center font-mono">
          <p className="text-[12.5px] font-bold tracking-[0.06em] text-[#00d4ff]">
            // SCAN TO JOIN
          </p>
          <p className="mt-1 text-[11px] leading-snug text-[#8b949e]">
            tap-to-unlock-sigma
            <br />
            .vercel.app
          </p>
          <p className="mt-2 text-[12.5px] font-bold tracking-[0.08em] text-[#3fb950]">
            [ VERIFIED ]
          </p>
        </div>
      </div>

      {/* BOTTOM TERMINAL FOOTER BAR */}
      <div className="relative z-10 mt-3 flex items-center justify-between px-1 font-mono text-[11.5px]">
        <span className="font-bold tracking-[0.06em] text-[#3fb950]">
          [ ACCESS GRANTED ]
        </span>
        <span className="flex items-center gap-1.5 text-[#8b949e]">
          <span>root@rathinam:~$</span>
          <span className="inline-block h-3.5 w-2 bg-[#3fb950]" />
        </span>
      </div>
    </div>
  );
}

/**
 * Renders a crisp 1000x1500 PNG matching Sample-Cyber-B-Pass.png pixel-for-pixel
 * and downloads it directly in the browser.
 */
export async function downloadPassPng(
  student: StudentRecord,
  qrContainer: HTMLDivElement | null
): Promise<void> {
  if (typeof document === "undefined") return;
  await document.fonts.ready;

  const W = 1000;
  const H = 1500;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const orbitronFamily =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--font-orbitron")
      .trim() || "Orbitron, sans-serif";
  const monoFamily =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--font-jetbrains-mono")
      .trim() || '"JetBrains Mono", monospace';

  // Helper: rounded rect path
  const roundRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // 1. Dark background
  ctx.fillStyle = "#090e14";
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle scattered binary matrix
  ctx.font = `500 22px ${monoFamily}`;
  ctx.textAlign = "center";
  for (const pt of BINARY_POINTS) {
    ctx.fillStyle = `rgba(63, 185, 80, ${pt.opacity})`;
    ctx.fillText(pt.bit, (pt.x / 100) * W, (pt.y / 100) * H);
  }

  // 3. Outer glowing cyan border
  ctx.save();
  ctx.shadowColor = "rgba(0, 212, 255, 0.5)";
  ctx.shadowBlur = 24;
  ctx.strokeStyle = "#00d4ff";
  ctx.lineWidth = 6;
  roundRect(24, 24, W - 48, H - 48, 42);
  ctx.stroke();
  ctx.restore();

  // 4. CYBER-B Shield Emblem SVG
  const shieldSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 132" width="140" height="154">
    <path d="M60 6L108 24V64C108 94 87 115 60 126C33 115 12 94 12 64V24L60 6Z" fill="#F4F8FB"/>
    <path d="M60 14L100 29V63C100 88 82 106 60 116C38 106 20 88 20 63V29L60 14Z" fill="none" stroke="#00C8FF" stroke-width="2.2" stroke-opacity="0.65"/>
    <circle cx="60" cy="14" r="3.2" fill="#FF8C24"/>
    <circle cx="100" cy="60" r="3.2" fill="#FF8C24"/>
    <circle cx="20" cy="60" r="3.2" fill="#FF8C24"/>
    <circle cx="60" cy="116" r="3.2" fill="#FF8C24"/>
    <path d="M40 34H67C77 34 83 40 83 49C83 55 79 60 73 62C80 64 85 70 85 78C85 88 78 94 67 94H40V34Z" fill="#E8F8FF" stroke="#00C8FF" stroke-width="4.5" stroke-linejoin="round"/>
    <path d="M48 42H65C71 42 74 45 74 50C74 55 71 58 65 58H48V42Z" fill="#FFFFFF" stroke="#00C8FF" stroke-width="2.5"/>
    <path d="M48 66H66C72 66 76 70 76 76C76 82 72 86 66 86H48V66Z" fill="#FFFFFF" stroke="#00C8FF" stroke-width="2.5"/>
    <circle cx="61" cy="56" r="7.5" fill="#FFF7EE" stroke="#FF8C24" stroke-width="3.2"/>
    <path d="M56.5 62L54 81H68L65.5 62" fill="#FFF7EE" stroke="#FF8C24" stroke-width="3.2" stroke-linejoin="round"/>
  </svg>`;

  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  try {
    const shieldImg = await loadImage(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shieldSvg)}`
    );
    ctx.drawImage(shieldImg, (W - 134) / 2, 72, 134, 148);
  } catch {
    // Ignore emblem failure
  }

  // 5. Header text
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 40px ${orbitronFamily}`;
  ctx.fillText("CYBER-B", W / 2, 260);

  ctx.fillStyle = "#eef4fa";
  ctx.font = `600 28px ${orbitronFamily}`;
  ctx.fillText("B.E. CSE (CYBER SECURITY) - SECTION B", W / 2, 314);

  ctx.fillStyle = "#7d8c9d";
  ctx.font = `500 24px ${orbitronFamily}`;
  ctx.fillText("RATHINAM TECHNICAL CAMPUS", W / 2, 358);

  // 6. Student photo frame
  const photoW = 430;
  const photoH = 510;
  const photoX = (W - photoW) / 2;
  const photoY = 398;

  ctx.save();
  ctx.shadowColor = "rgba(0, 212, 255, 0.55)";
  ctx.shadowBlur = 28;
  ctx.fillStyle = "#ffffff";
  roundRect(photoX, photoY, photoW, photoH, 26);
  ctx.fill();
  ctx.restore();

  try {
    const photoImg = await loadImage(student.photo);
    ctx.save();
    roundRect(photoX, photoY, photoW, photoH, 26);
    ctx.clip();

    // Cover-fit aligned to top (object-cover object-top)
    const imgAspect = photoImg.naturalWidth / photoImg.naturalHeight;
    const boxAspect = photoW / photoH;
    let sx = 0;
    let sy = 0;
    let sw = photoImg.naturalWidth;
    let sh = photoImg.naturalHeight;
    if (imgAspect > boxAspect) {
      sw = photoImg.naturalHeight * boxAspect;
      sx = (photoImg.naturalWidth - sw) / 2;
    } else {
      sh = photoImg.naturalWidth / boxAspect;
      sy = 0; // Keep top of head framed cleanly
    }
    ctx.drawImage(photoImg, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
    ctx.restore();
  } catch {
    // Ignore image failure
  }

  ctx.save();
  ctx.strokeStyle = "#00d4ff";
  ctx.lineWidth = 6;
  roundRect(photoX, photoY, photoW, photoH, 26);
  ctx.stroke();
  ctx.restore();

  // 7. Student Name (Orbitron) + RTC (JetBrains Mono) + Access Level
  let namePx = 68;
  if (student.name.length >= 19) namePx = 46;
  else if (student.name.length >= 14) namePx = 56;

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${namePx}px ${orbitronFamily}`;
  ctx.fillText(student.name, W / 2, 988, W - 120);

  ctx.fillStyle = "#00d4ff";
  ctx.font = `700 ${student.rtc ? 42 : 30}px ${monoFamily}`;
  ctx.fillText(
    student.rtc || "CYBER-B // SPECIAL PASS",
    W / 2,
    1046
  );

  ctx.fillStyle = "#7d8c9d";
  ctx.font = `500 23px ${monoFamily}`;
  ctx.fillText("ACCESS LEVEL: STUDENT  //  SESSION 2026-27", W / 2, 1094);

  // 8. QR Code box + right labels
  const qrBoxSize = 236;
  const qrX = 94;
  const qrY = 1138;

  ctx.fillStyle = "#090e14";
  ctx.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
  ctx.strokeStyle = "#00d4ff";
  ctx.lineWidth = 4;
  ctx.strokeRect(qrX, qrY, qrBoxSize, qrBoxSize);

  const svgEl = qrContainer?.querySelector("svg");
  if (svgEl) {
    const serialized = new XMLSerializer().serializeToString(svgEl);
    try {
      const qrImg = await loadImage(
        `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`
      );
      ctx.drawImage(qrImg, qrX + 18, qrY + 18, qrBoxSize - 36, qrBoxSize - 36);
    } catch {
      // Ignore QR serialization failure
    }
  }

  ctx.textAlign = "left";
  const textX = qrX + qrBoxSize + 44;
  ctx.fillStyle = "#00d4ff";
  ctx.font = `700 32px ${monoFamily}`;
  ctx.fillText("// SCAN TO JOIN", textX, qrY + 46);

  ctx.fillStyle = "#8b949e";
  ctx.font = `400 28px ${monoFamily}`;
  ctx.fillText("tap-to-unlock-sigma", textX, qrY + 102);
  ctx.fillText(".vercel.app", textX, qrY + 140);

  ctx.fillStyle = "#3fb950";
  ctx.font = `700 32px ${monoFamily}`;
  ctx.fillText("[ VERIFIED ]", textX, qrY + 210);

  // 9. Bottom bar: [ ACCESS GRANTED ] + root@rathinam:~$ █
  ctx.textAlign = "left";
  ctx.fillStyle = "#3fb950";
  ctx.font = `700 30px ${monoFamily}`;
  ctx.fillText("[ ACCESS GRANTED ]", 68, H - 56);

  ctx.textAlign = "right";
  ctx.fillStyle = "#8b949e";
  ctx.font = `500 28px ${monoFamily}`;
  ctx.fillText("root@rathinam:~$", W - 102, H - 56);

  ctx.fillStyle = "#3fb950";
  ctx.fillRect(W - 86, H - 82, 20, 30);

  // Trigger download
  const link = document.createElement("a");
  const cleanFileName = student.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  link.download = `Cyber-B-Pass-${cleanFileName || student.id}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

"use client";

import { AlertTriangle } from "lucide-react";

export function SetupBanner() {
  return (
    <div className="mb-4 rounded-xl border border-[#f0b429]/50 bg-[#2a1f08]/85 p-4 text-xs text-[#f6d365] sm:text-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#f0b429]" />
        <div className="space-y-1.5">
          <p className="font-bold text-[#f0b429]">
            [ WARN ] Supabase environment variables not configured
          </p>
          <p className="text-[#e6edf3]/85">
            Copy <code className="rounded bg-black/40 px-1.5 py-0.5">.env.local.example</code>{" "}
            to <code className="rounded bg-black/40 px-1.5 py-0.5">.env.local</code>, add{" "}
            <code className="rounded bg-black/40 px-1.5 py-0.5">NEXT_PUBLIC_SUPABASE_URL</code>{" "}
            and{" "}
            <code className="rounded bg-black/40 px-1.5 py-0.5">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>,
            and run <code className="rounded bg-black/40 px-1.5 py-0.5">supabase/schema.sql</code>{" "}
            in your Supabase SQL Editor.
          </p>
        </div>
      </div>
    </div>
  );
}

<p align="center"><img src=".github/readme/banner.webp" width="100%" alt="Tap to Unlock: A class Christmas photo that everyone unlocks together"></p>

<p align="center"><a href="https://tap-to-unlock-sigma.vercel.app"><img src=".github/readme/live.webp" width="290" alt="Open the live site"></a></p>

Real-time synchronized group photo pixel-reveal & Christmas class video web app built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, and **Supabase Realtime** for **RATHINAM — B.E. CSE (Cyber Security) - B**.

<p align="center"><picture><source media="(max-width: 600px)" srcset=".github/readme/short-phone.webp"><img src=".github/readme/short.webp" width="100%" alt="One class photo, hidden until everyone in the room helps to reveal it. The big screen shows a QR code and a hidden photo. Students join on their phones and tap together. The photo unlocks on every screen at the same moment."></picture></p>

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-1-phone.webp"><img src=".github/readme/title-1.webp" width="100%" alt="A look inside"></picture></h3>

<p align="center"><img src=".github/readme/look.webp" width="100%" alt="Tap to Unlock start screen and host screen"></p>

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-2-phone.webp"><img src=".github/readme/title-2.webp" width="100%" alt="Screens"></picture></h3>

- `/host` — Big screen / TV controller with large QR code, short room code, required-phone stepper, **FILL** & **COUNTDOWN** unlock modes, live joined/tapped counters, and Reset button.
- `/join` — Mobile-first student screen with optional nickname, giant **TAP TO UNLOCK** / **HOLD TO UNLOCK** button, live status, haptic vibration + sound effects, and synced unlock reveal.

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-3-phone.webp"><img src=".github/readme/title-3.webp" width="100%" alt="For developers"></picture></h3>

<details>
<summary><b>1. Swap Your Group Photo & Video</b></summary>

Open `src/lib/config.ts` and replace the two placeholder constants at the top:
- `GROUP_PHOTO_URL` — your class group photo URL (or `/media/group-photo.png` placed in `public/media/`)
- `VIDEO_URL` — your Christmas class MP4 URL (Supabase Storage, Cloudflare R2, Vercel Blob, or `/media/christmas-class-video.mp4` placed in `public/media/`)

</details>

<details>
<summary><b>2. Set Up Supabase</b></summary>

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the full script in `supabase/schema.sql`. This creates `sessions` and `participants`, sets `replica identity full`, enables **Supabase Realtime** for both tables, and adds classroom RLS policies.
3. Copy `.env.local.example` to `.env.local` and fill in:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
   ```

</details>

<details>
<summary><b>3. Run Locally</b></summary>

```bash
npm install
npm run dev
```
Open `http://localhost:3000/host` on your laptop/TV and scan the QR code (or open `http://localhost:3000/join` in another tab/phone on the same network).

</details>

<details>
<summary><b>4. Deploy to Vercel</b></summary>

1. Push the `tap-to-unlock` folder to a GitHub repository (or deploy directly with `npx vercel`).
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in **Vercel → Project Settings → Environment Variables**.
3. Deploy! The QR code on `/host` automatically uses your live Vercel URL.

</details>

---

<p align="center">
  <a href="https://github.com/Amulpappu"><img src=".github/readme/more.webp" width="290" alt="More projects by Lohith"></a>
  <a href="https://lohith-portfolio-ten.vercel.app"><img src=".github/readme/portfolio.webp" width="290" alt="See my portfolio"></a>
</p>

<p align="center">Built by <b>Lohith K</b>, B.E. CSE (Cyber Security) student at Rathinam Technical Campus. <a href="https://www.linkedin.com/in/lohith-k-b1331a3a8">LinkedIn</a></p>

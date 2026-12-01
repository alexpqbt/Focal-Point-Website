# Focal Point

Black page with a slowly spinning white wireframe globe on a tilted axis and
three glowing particles (bright head + fading tail) orbiting it in the same
direction, each with a random speed and orbit radius.

Stack: Vite, React, TypeScript, Tailwind CSS v4, three.js.

## Run locally

Requires Node.js 20.19+ (or 22.12+).

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build into dist/
npm run preview  # serve the production build
```

## Tweak the scene

All settings are constants at the top of `src/components/GlobeScene.tsx`:
globe spin speed, axis tilt, number of grid lines, particle count, tail length,
and the random ranges for orbit radius and speed.

## Deploy (Vercel, free Hobby plan)

1. Push this folder to a GitHub repository.
2. Sign in at https://vercel.com with GitHub, click **Add New → Project**,
   import the repository. Vercel detects Vite automatically
   (build command `npm run build`, output `dist`).
3. Click **Deploy**. The site is live at `https://<project-name>.vercel.app`,
   and every push to `main` redeploys it.

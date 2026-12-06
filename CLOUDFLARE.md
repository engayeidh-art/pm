# Cloudflare deployment (madar-projects)

The app is a pure client-side React SPA (IndexedDB storage, no Gemini/server calls). On Cloudflare it runs as a Worker with static assets:

- `worker/index.js` — password gate (login page + signed HttpOnly cookie), sync API (`/api/sync/*`) backed by Workers KV, serves `dist/` via the `ASSETS` binding.
- `src/storage.ts` — IndexedDB stays the offline-first store; every write is queued and pushed to the server, and on boot the server is pulled (newest `updatedAt` wins, deletes are tombstoned).
- `wrangler.jsonc` — config. Secrets (never commit): `APP_PASSWORD`, `SESSION_SECRET`.

```
npm install --legacy-peer-deps && npm run build
npx wrangler secret put APP_PASSWORD     # login password
npx wrangler secret put SESSION_SECRET   # random 32+ bytes, signs the cookie
npx wrangler deploy
```

Templates use `updatedAt` (falling back to `createdAt`) and follow the same newest-wins pull as projects.

The sample project is not auto-created on first load; existing KV data is pulled as-is. Logout is `/logout` (visible in the app). Excel is SheetJS 0.20.3.

Not synced between devices: the linked Excel file handle (File System Access API is per-device) and the local Excel backup copy.

# Reel render worker (Social Media Manager, 26bj-1)

Supabase edge functions cannot run FFmpeg, so Reels are made by this small program. It holds **no database key, storage key
or Instagram token**: it asks the `smm` edge function for work with its own secret and receives signed links.

1. An organizer presses **Render the Reel**. The `smm` function checks the storyboard and queues a job (`smm_render_jobs`).
2. The worker calls `worker/claim`, downloads the chosen photos, video clips, licensed music and logo, and renders
   **1080x1920 (9:16), H.264 + AAC, 30 fps, 15 to 30 s** with the JVT end screen. `ffprobe` checks the result.
3. It uploads the MP4 and a cover JPEG with one-time links and calls `worker/finish`. The Reel Studio shows the video.
4. (26bq) Along the way it calls `worker/progress` (Downloading, Rendering, Uploading). That keeps the job alive and shows the
   stage in the Reel Studio; when the answer says the job is no longer running (stopped in the app or timed out) it gives up.
   A 401 or 404 from the function is printed with the setting to fix, so a failed GitHub run explains itself.

## Settings

| Name | Where | Value |
|---|---|---|
| `SMM_WORKER_SECRET` | `smm` function secret **and** the worker | a long random string (`openssl rand -hex 32`, or the PowerShell line in `docs/SOCIAL_INSTAGRAM.md`) |
| `SMM_URL` | the worker | `https://<project>.supabase.co/functions/v1/smm` |
| `SMM_FONT` (optional) | the worker | a `.ttf` font for on-screen text (default DejaVu Sans Bold) |

## Where to run it (choose one)

- **GitHub Actions** (no extra hosting): add the repository secrets `SMM_URL` and `SMM_WORKER_SECRET`, then run the
  workflow *SMM Reel render*. To start it automatically when a Reel is queued, give the `smm` function
  `SMM_GITHUB_TOKEN` (a fine-grained token with "Actions: Read and write" on this repository only) and `SMM_GITHUB_REPO` (`owner/name`).
  Step-by-step setup and troubleshooting: `docs/SOCIAL_INSTAGRAM.md`, "Reel render worker".
  A Reel takes a few minutes, mostly for the runner to start.
- **Container job** (faster, scales to zero): build `Dockerfile` in this folder and run it as an Azure Container Apps Job
  or a Google Cloud Run Job with the two settings above, on a schedule (e.g. every 5 minutes) or started through
  `SMM_WORKER_WEBHOOK`.

Run once by hand: `SMM_URL=... SMM_WORKER_SECRET=... node worker/smm-render/render.mjs`.
Test: `npm run test:worker` (renders a sample Reel when FFmpeg is installed).

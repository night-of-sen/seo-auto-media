# seo-auto-media

Stateless cloud FFmpeg + Edge-TTS video render worker (`<=30s` MP4) and temporary GitHub Releases CDN (`seo-auto-videos`).

Contains zero business logic, zero credentials, and zero site configurations.

## Render storage

GitHub Release remains the default when `R2_PUBLIC_BASE_URL` is absent.
For R2, set the matching public HTTPS base in the scheduler and the renderer.
In the **media repository** configure Actions secrets `R2_PUBLIC_BASE_URL`,
`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
The credential needs write access to the chosen bucket. Only the upload step receives it.
Keep storage modes aligned across both services. The workflow rejects a conflicting
mode before rendering to prevent publishing a private-storage job to Releases.

After five successful uploads under `videos/<site_id>/`, the renderer writes
`jobs/<job_id>.json` with the MP4, captions, thumbnail and metadata. Configure
the public endpoint to avoid caching `jobs/` responses, including 404s. A failed
render or asset upload writes a failure receipt when R2 is available. If the
runner is interrupted or R2 is unavailable, the scheduler eventually stops
polling. Check the existing job and receipt before starting another render.

Run `python -B -m unittest discover -s tests` from the repository root to test
receipt handling without a render or a storage connection.

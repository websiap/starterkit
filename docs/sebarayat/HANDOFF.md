# SebarAyat handoff

## Where the work stands (2026-12-26)

- Branch `usecase/sebarayat` of the starter's repository, in its own worktree `../websiap-starterkit-sebarayat`.
- Released: `sebarayat/v0.1.2`. Phases 0 to 4 of [PLAN.md](PLAN.md) are complete.
- Done after that release, committed, **not pushed and not released**: three bug fixes found while taking screenshots.
  1. "Buat video" no longer fails with "Unsupported codec type.": the export picks a way the browser really has.
  2. The header of `/video` fits a phone (360 and 390 px).
  3. The first frame of a video without a cover shows the verse, so its thumbnail is not empty.
- `bun run check`, `bun run test`, and `bun run init-project --check` pass.

## Next

1. The user looks at the fixes, then push, and release `sebarayat/v0.1.3` when asked (skill `websiap-release`).
2. Try an export on a real iPhone (Safari) and a real Android phone: not proven yet, see below.
3. After that: phase 6 (release gate) in PLAN; phase 5 is optional.

## What exists

- One plugin, `src/features/sebarayat/`: public editors (`app/editor/`), rendering and export (`editor/`), pure logic (`lib/`), admin pages (`admin/`).
- Making a video, in `editor/`: `videoPlan.ts` chooses the way, `encodeVideo.ts` does it, `webmDuration.ts` adds the length `MediaRecorder` leaves out of a WebM, `renderVideoFrame.ts` draws a frame. Tests with a faked browser: `video.test.ts`.
- The order: WebCodecs with H.264, else VP9, and AAC, else Opus, always in an MP4; when the video or the sound cannot be encoded that way, `MediaRecorder` (takes as long as the video lasts); otherwise a message before the work starts. A video with recitation is never made without its sound.
- `/video` has no language switch; its page text is Indonesian. Only the two export messages follow the language chosen on `/` (`loadLang` in `app/editor/i18n.ts`).
- Public lists are cached in the Durable Object and the Worker (`server.ts`, `cache.ts`).

## Good to know

- Worker name `sebarayat`; Durable Object alias `SebarAyatDb` (the class stays `Db` in the source).
- Rendering stays on the device. Never bundle the QCF v2 fonts or recitation MP3s, and never change a verse or a translation.
- Codecs differ per browser: Chrome on Windows has H.264 and AAC; Chromium on Linux (Playwright) has no AAC, so it makes H.264 with Opus. A video with VP9 or Opus may not play in every app or on older phones.
- Not proven: Safari, Firefox, Android, a real phone, 1080p, and a long video. The recorder path was tried by taking `VideoEncoder` away in Chromium and Windows Chrome. It needs the tab to stay visible: a hidden tab freezes the picture.
- "Frasa mengikuti bacaan": the first phrase of a video without a cover is shown whole from the start (only the glow follows the recitation); the next phrases still appear word by word.
- "Buat video" waits until the recitation is loaded; before, a quick click gave a silent video or the recitation of the verse before.
- On a phone the image page `/` shows no link to `/video` (the switch in its header is hidden below 640 px). It was so before these fixes; the user has not decided on it.

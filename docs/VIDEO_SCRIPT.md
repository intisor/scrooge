# Demo Video Script and Public Launch Content

This folder contains everything needed to publish Scrooge for Fly.io Hack-mas 2026.

## 1. Video assets already in the repository

| File | What it is | Length |
| --- | --- | --- |
| `docs/media/scrooge-demo.mp4` | 1920x1080 motion-graphics demo video, exported from the video artifact | 59 seconds |
| `docs/media/demo-recording.webm` | Real screen recording of the built-in browser clicking **Run Scrooge Demo Now**, completing a live run, showing repeat sins, and scrolling through the persona cards | about 30 seconds |
| `docs/media/dashboard-full.png` | Dashboard hero: banner, Scrooge-O-Meter, 0/100, KRAMPUS stamp | still |
| `docs/media/dashboard-running.png` | Dashboard while the demo is running | still |
| `docs/media/dashboard-repeat.png` | Pinecone Repeat-Sin Tracker listing 6 previously seen findings | still |
| `docs/media/dashboard-personas.png` | Persona cards with findings, severity pills, PLSE fixes, screenshots | still |
| `docs/media/persona-gremlin.png` | Evidence: red email border + raw SQLITE_MISMATCH 500 error | still |
| `docs/media/persona-doubleclicker.png` | Evidence: "Order #3 received" after 3 clicks on throttled 3G | still |
| `docs/media/persona-abandoner.png` | Evidence: form fields empty after reload | still |
| `docs/media/audit-report.md` | GitHub-ready Naughty / Nice audit comment | text |
| `docs/media/report.html` | Standalone Ugly Sweater scorecard | HTML |

The editable video artifact is titled **"Scrooge - Fly.io Hack-mas 2026 Demo"** in the artifacts panel and opens with `/#artifact=01a2b0b3-4c02-71ee-88c3-bd6dcc3d764d`.

The motion-graphics MP4 has no audio track. To add music or voiceover, open the video artifact in the editor, drag `docs/media/demo-recording.webm` into the Media panel, add a sound clip, and export again.

## 2. Published motion-graphics video: scene breakdown

| Time | Scene | On-screen content |
| --- | --- | --- |
| 0:00 to 0:06 | Title | SCROOGE, The Adversarial Human-Fault Tolerance PR Agent, Fly.io Hack-mas 2026, Zero secrets in the VM |
| 0:06 to 0:12 | Problem | CI tests for robots. Scrooge tests for humans. Three persona cards |
| 0:12 to 0:19 | Zero-token architecture | FLY.IO SPRITE -> SPRITES GATEWAY -> GitHub, Pinecone, Discord. SECRETS IN SPRITE: 0 |
| 0:19 to 0:27 | Checkpoint loop | demo-shop :4173 -> sprite checkpoint create -> 3 personas each followed by restore v1. restoresExecuted = 3 |
| 0:27 to 0:36 | Persona 1 evidence | Mock ColdLogic form with red email border, INVALID EMAIL ADDRESS, phone 0000, raw 500 error, and 3 findings (-10, -15, -25) |
| 0:36 to 0:45 | Personas 2 and 3 | 3G throttle + 3 clicks -> 3 duplicate orders (-30) + void state (-10); reload wipes draft (-20) |
| 0:45 to 0:53 | Verdict | 0 / 100, KRAMPUS stamp, all 6 finding codes, 6 repeat sins recalled from Pinecone |
| 0:53 to 0:59 | Outro | Ship software that survives real humans. Built on Fly.io Sprites + Connectors. npm run demo, npm run serve |

## 3. 60-second screen-capture script (with voiceover)

Record this in the built-in browser against the running Sprite dashboard. Keep the mouse slow and deliberate.

| Time | Action on screen | Voiceover |
| --- | --- | --- |
| 0:00 to 0:06 | Show the Ugly Sweater dashboard top half. Point at the security banner. | "Traditional CI checks if your app works for robots. Scrooge checks if it survives tired humans. It runs on a Fly.io Sprite and holds zero secrets." |
| 0:06 to 0:10 | Hover the Ping-Pong: the Scrooge-O-Meter, KRAMPUS stamp, Run button. | "One click boots the ColdLogic Shop, a deliberately hostile order form." |
| 0:10 to 0:16 | Click **Run Scrooge Demo Now**. Let the step log stream. | "Scrooge takes a whole-VM Sprite checkpoint, then unleashes three chaotic personas." |
| 0:16 to 0:22 | Let persona 1 and restore log lines run. | "The Gremlin types three letters, submits zero-zero-zero-zero as a phone number, and sends a text amount that leaks a raw SQL error." |
| 0:22 to 0:28 | Let persona 2 and restore log lines run. | "The Double-Clicker throttles the network to 3G and clicks three times. Three duplicate orders hit the database." |
| 0:28 to 0:33 | Persona 3 lines and verdict appear. | "The Abandoner reloads mid-form. The draft is wiped. Between each persona, Scrooge restores the baseline checkpoint. Three restores, zero leftover state." |
| 0:33 to 0:40 | Scroll to the persona cards. Show screenshots and severity pills. | "Six Cold Logic traps, one hundred and ten penalty points. The verdict is zero out of one hundred: KRAMPUS." |
| 0:40 to 0:47 | Scroll to the Pinecone Repeat-Sin Tracker. | "On the second run, Pinecone remembers every finding and calls out repeat sins. GitHub gets the audit comment and Discord gets the verdict card, all through Sprites connectors. No token ever enters the VM." |
| 0:47 to 0:55 | Back to the top. Show the banner again. | "Scrooge. Human-fault tolerance for the web, built on Fly.io Sprites and Connectors for Hack-mas 2026." |

Optional insert at 0:47: cut to the GitHub PR comment rendered by the GitHub connector, then back to the dashboard banner.

## 4. Public post copy

### X / Twitter

```text
Meet Scrooge: an adversarial PR agent that tests your app against 3 chaotic humans (not robots).

- Boots your app in a Fly.io Sprite
- Whole-VM checkpoint + restore between personas
- Posts a Naughty/Nice audit to GitHub, Pinecone and Discord with ZERO tokens in the VM

And yes, the dashboard is a glorious ugly sweater.

@flydotio #Hackmas #Sprites
```

### LinkedIn

```text
Most CI suites prove that software works for careful robots. They do not prove that it survives tired humans.

I built Scrooge for Fly.io Hack-mas 2026. It boots a target web app inside a Fly.io Sprite, creates a whole-VM checkpoint, and runs three Playwright personas against the live UI:

- The 0000 Bypass Gremlin: types 3 characters into email, submits a dummy phone number, and rebels against the amount schema.
- The 3G Double-Clicker: throttles the network with CDP, clicks submit three times, and checks for duplicate database rows.
- The Mid-Thought Abandoner: types half a form, reloads, and checks whether the draft survived.

Between every persona, Scrooge restores the Sprite checkpoint so each test starts from a pristine filesystem and SQLite database. It then scores the experience from 100 with a deterministic rubric and posts a Naughty / Nice audit to GitHub, Pinecone, and Discord through Sprites connectors. The Sprite never holds a provider token. The dashboard is an intentionally tacky knitted-holiday-sweater scorecard with blinking fairy lights and a giant KRAMPUS stamp.

Pinecone gives Scrooge a memory: a second run recalls every repeat offense ("seen 1x before").

Built on Fly.io Sprites, zero-token Sprites connectors, Playwright, Express, and SQLite. Demo video and repo in the comments.

@flydotio #Hackmas #Sprites #HumanFaultTolerance
```

### YouTube / Shorts / TikTok title and description

```text
Title: Scrooge - The Adversarial Human-Fault Tolerance PR Agent (Fly.io Hack-mas 2026)

Description:
CI tests for robots. Scrooge tests for tired humans.
Three chaotic personas attack a web app inside a Fly.io Sprite. A whole-VM checkpoint restores the database between every persona. GitHub, Pinecone, and Discord get the verdict via zero-token Sprites connectors. Ugly sweater dashboard included.

Built for Fly.io Hack-mas 2026.
```

### Repository description (one line)

```text
Adversarial human-fault tolerance PR agent on Fly.io Sprites: 3 chaotic personas, checkpoint/restore between each, zero-token connectors, ugly sweater dashboard.
```

## 5. Hack-mas submission form copy

- **Project name:** Scrooge
- **Tagline:** The Adversarial Human-Fault Tolerance PR Agent
- **What it does:** Boots a target web app in a Fly.io Sprite, snapshots the whole VM, attacks the UI with 3 chaotic human personas (Playwright + CDP throttling), restores the checkpoint after every persona, scores the result 0 to 100 (NICE / COAL / KRAMPUS), and publishes the audit to GitHub, Pinecone, and Discord without any token inside the Sprite.
- **How it uses Sprites:** Whole-VM `sprite checkpoint create` / `sprite restore` between personas; `sprite-env service register` hosts the dashboard; all provider calls go through Sprites Connectors discovered with `sprite-env connectors find`.
- **Connectors used:** GitHub (PR comment), Pinecone (repeat-sin memory with deterministic 16-dim feature vectors), Discord (verdict embed).
- **Prizes targeted:** Grand Prize, Ugliest Sweater Award, Pinecone partner prize.
- **Video link:** paste the public URL of `docs/media/scrooge-demo.mp4` (or the YouTube/X upload).
- **Repo link:** paste the public repository URL.
- **Live Sprite URL:** paste the registered dashboard service URL.

## 6. Publishing checklist

- [ ] Record the 60-second screen capture on the Sprite service URL using the script in section 3.
- [ ] Add the live recording and optional music/voiceover to the video artifact if you want a narrated version.
- [ ] Upload `docs/media/scrooge-demo.mp4` (or the narrated recording) to YouTube, X, or LinkedIn.
- [ ] Post the X and LinkedIn copy above with `@flydotio` tagged and links in the replies.
- [ ] Confirm the GitHub PR comment was posted through the connector on a real PR.
- [ ] Confirm a second run shows Pinecone repeat sins.
- [ ] Submit the repo link, demo link, and video link at `https://fly.io/hackmas` before Friday, Jan 1, 2027, 23:59 PST.

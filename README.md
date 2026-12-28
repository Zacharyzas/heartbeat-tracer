# Heartbeat Tracer

See your heartbeat in your face, using only a laptop webcam.

Heartbeat Tracer measures your pulse from tiny color changes in your skin. It runs entirely in the browser: no server, no account, no paid APIs, and no video or data ever leaves your device.

Built for **Cosmo Hacks 2026** (theme: *Tech for Student & Community Life*).

> **Not a medical device.** Do not use it to diagnose, treat or monitor any condition.

## What it does

| Feature | What you see |
|---|---|
| **30-second reading** | Look at the camera while it counts down, then get one number that stays on screen. It can finish in 10 seconds when your pulse is very clear, and takes up to 45 when it is faint. |
| **Two Hearts** | Sit next to a friend and see both heartbeats at once, side by side, from one webcam. |
| **Live heart rate** | A BPM number that follows you moment by moment, a pulse waveform, and a signal meter. If the signal is not good enough, no number is shown. |
| **Pulse Mirror** | Your own video with the pulse's color change amplified, so your face visibly flushes with each beat. *Compare* shows the untouched picture beside it. |
| **Blood flow** | A heat map of *pulse strength* across your face. |
| **Breathing** | Breaths per minute, from the slow rise and fall of your face and shoulders. |
| **Calm Before the Test** | One minute of guided breathing for students, with heart rate before and after. |
| **How it works** | Every step of the measurement, from skin to number, running live on your own face. |
| **Accuracy test** | Log a reference BPM next to the app's reading and export the results as a markdown table. |

**No webcam?** Press **Try a sample face**. A drawn face with a made-up pulse replaces the camera, and nothing else changes: the app has to find the pulse from the picture. Move the slider to change the true heart rate and watch it catch up. Sample readings are always labeled and can’t be added to the accuracy log.

**No internet?** After the first visit the whole app is saved in your browser and works offline.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer and a webcam.

```bash
npm install
npm run dev
```

Open http://localhost:5173 in Chrome, Edge or Safari, press **Start camera** and allow access. The 30-second reading starts by itself as soon as it sees your face.

For the best signal, face a window or lamp and sit comfortably. Small movements are fine. In a dim room, press **Screen light** to light your face with the laptop screen.

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Signal processing tests |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the built version |
| `npm run deploy` | Build and publish to GitHub Pages |

## Put it online for free

**Live site:** https://zacharyzas.github.io/heartbeat-tracer/

It is hosted on GitHub Pages. To publish a new version:

```bash
npm test && npm run deploy
```

This builds the app and pushes the result to the `gh-pages` branch. For your own copy, push this project to a public repository, run the command, then open **Settings → Pages** and choose **Deploy from a branch**, `gh-pages`, `/ (root)`. GitHub Pages uses HTTPS, which browsers require for camera access.

## How it works

**The idea (rPPG).** Each heartbeat pushes a little more blood into the skin of your face. Blood absorbs light, green light most of all, so your skin gets very slightly darker and redder, then recovers. The change is well under 1% of the skin's brightness: too small to see, but a camera averaging thousands of pixels can pick it up. This is called *remote photoplethysmography*, or rPPG. It is the same effect a smartwatch uses, without touching you.

**From video to BPM**

1. **Find skin.** MediaPipe Face Landmarker tracks the face. The app reads the forehead and both sides of the face, leaving out the eyes, brows and lips because they move. That is about 65% of the visible skin. More skin means more pixels to average, which helps most with faint pulses, dim rooms and sitting farther away.
2. **Average.** Thousands of pixels per region become one red, green and blue value per frame. Averaging cancels camera noise.
3. **POS.** The three colors are turned into one pulse signal (explained below).
4. **Filter.** Only 0.7–3.5 Hz is kept, which is 42–210 beats per minute.
5. **Find the rhythm.** Every half second, a Fourier transform (FFT) over the last 10 seconds shows how strong each possible rhythm is. Frequency × 60 is BPM.
6. **Follow it.** A tracker keeps a probability for every BPM from 42 to 210 and updates it with each new spectrum. A real pulse keeps gathering support at one rate, while noise jumps around. This is what keeps the number steady when you shift in your chair.
7. **Check.** The pulse has to stand out from the noise, last several seconds, and be supported by at least two of the three skin regions. Otherwise the app shows a tip instead of a number.

**The 30-second reading** works differently from the live number. The live number has to be sure at every moment, so it needs a strong signal. The 30-second reading records first and decides afterwards. It looks for the one path through time, letting the heart rate drift a little, that has the most support over the whole recording (the Viterbi algorithm). A faint pulse that never wins any single moment can still win overall. Moments when your head was moving count for less. Two checks must pass before a number appears: the path has to clearly beat every rival rate, and the color change has to look like blood, which dims green much more than red. Camera color noise has no such preference.

**Why POS.** The simplest method watches only the green channel. It is easily fooled by movement and lighting, and does worse on darker skin, where the pulse signal is smaller. POS (*Plane-Orthogonal-to-Skin*) fixes much of this in two steps:

- It divides each color by its own recent average, which removes most of the influence of skin tone and lamp color.
- It combines red, green and blue so that brightness changes hitting all three equally, such as a moving shadow, cancel out. Blood changes the three by *different* amounts, so the pulse survives.

**Two Hearts** runs the full measurement separately for each face. Each person keeps their own seat, so readings are never mixed up if someone looks away, and a seat is wiped when a person leaves.

**Pulse Mirror** is a form of Eulerian video magnification. The face is divided into a 24 × 24 grid that moves with your head. Each cell is filtered around your measured heart rate, multiplied (often about 100×) and added back to the video on the GPU. It is your real signal made larger, not an animation. When there is no reliable pulse, the effect fades out.

**Blood flow** runs POS separately on each small patch and measures how clearly your heart rate stands out there (signal-to-noise ratio). It shows *how strong the optical pulse signal is*. Lighting, hair and angle affect it too, so it is not a measurement of blood volume or circulation.

**Breathing** compares two slow vertical movements, the face landmarks and the shoulders below the chin, and uses whichever has the clearer rhythm.

## Accuracy

*Placeholder: replace this table with your own results from the app's Accuracy page (**Copy markdown**).*

| # | Date | Reference (BPM) | Measured with | Heartbeat Tracer (BPM) | Error (BPM) | Conditions |
|---|------|-----------------|---------------|------------------------|-------------|------------|
| 1 | – | – | – | – | – | – |
| 2 | – | – | – | – | – | – |
| 3 | – | – | – | – | – | – |

The automated tests use *simulated* skin colors with a known pulse, across three skin tones and rates from 48 to 165 BPM. They also include simulated people who sway, fidget and shift in their chair. They show that the math works. They do not show how accurate the app is on real people.

**Known limits**

- Movement, talking, dim or flickering light, heavy makeup and hair over the forehead all weaken the signal.
- POS reduces the skin-tone gap but does not remove it. Darker skin returns less light, so good lighting matters more. In our simulations, readings on dark skin more often end in “no clear pulse”.
- The signal check is not perfect. With the current version, none of 600 simulated recordings without a pulse gave a false 30-second reading, and none of 12 harsher browser tests did. An earlier version gave 1 in 19 in similar browser tests, so treat a surprising number with care and measure again. The live number was falsely shown under 1% of the time in normal conditions and about 3% with heavy movement and color noise.
- Before/after differences of a few BPM can be noise.

## Privacy

- Video is processed frame by frame in memory. It is never recorded, saved or uploaded.
- There is no backend, no analytics and no account.
- The face tracking model, its runtime and the fonts are all served with the app, not from outside services.
- The page's Content Security Policy tells the browser to block connections to any other site.
- MediaPipe is pinned to version 0.10.21. The newer release we checked (1.5.0) contains code that sends usage metrics to Google; 0.10.21 does not.
- **Save signal data** on the Accuracy page downloads a file to your computer with average skin colors as numbers. It contains no images, and it goes nowhere unless you share it.
- Your accuracy log is stored in this browser's local storage. Delete entries on the Accuracy page. The app's own files are also saved so it works offline. Names typed in Two Hearts are never stored.
- The strongest proof: after the first visit, turn off your Wi-Fi. Everything still works.

You can check this yourself: open the browser's developer tools, watch the Network tab, and use the app. After the page loads and saves itself for offline use, nothing else is requested.

## AI Use

This project was built with **Claude Code**, Anthropic's AI coding tool. From a written project brief, Claude Code wrote the application code, tests, visual design and this README. It was tested during development with a simulated face and pulse. Accuracy measurements on real people are done by the project's author.

The app itself uses one machine learning model, MediaPipe Face Landmarker, which runs locally to find the face. Heart rate, breathing and the visual effects are conventional signal processing.

## References

- W. Wang, A. C. den Brinker, S. Stuijk, G. de Haan. *Algorithmic Principles of Remote PPG.* IEEE Transactions on Biomedical Engineering, 2017. (POS)
- H.-Y. Wu et al. *Eulerian Video Magnification for Revealing Subtle Changes in the World.* ACM Transactions on Graphics (SIGGRAPH), 2012.
- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker), Apache License 2.0.
- Fonts: Anybody and Instrument Sans, SIL Open Font License.

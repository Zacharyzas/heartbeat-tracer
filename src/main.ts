import '@fontsource-variable/anybody/standard.css';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import { Engine, now } from './engine';
import { Stage } from './render/stage';
import { $, el, type View } from './ui/dom';
import { saveForOffline } from './offline';
import { AccuracyView } from './ui/accuracy';
import { CalmView } from './ui/calm';
import { DuoView } from './ui/duo';
import { HowView } from './ui/how';
import { MonitorView } from './ui/monitor';
import { SampleBar } from './ui/sampleBar';
import { WelcomeView } from './ui/welcome';

const app = $(document, '#app');

function boot(): void {
  const engine = new Engine();
  const stage = new Stage(engine);

  const header = el(
    'header',
    'bar',
    `<a class="brand" href="#monitor"><img src="./icon.svg" alt="" width="28" height="28" />Heartbeat Tracer</a>
     <nav aria-label="Main"></nav>
     <button class="button quiet light" type="button" aria-label="Screen light" aria-pressed="false" hidden><span class="long">Screen light</span><span class="short">Light</span></button>
     <button class="button quiet stop" type="button" aria-label="Stop camera" hidden><span class="long">Stop camera</span><span class="short">Stop</span></button>`,
  );
  const main = el('main');
  const footer = el('footer', 'foot', '<p>Not a medical device.</p><p>Runs entirely on this device. No video or data is sent anywhere.<span class="saved" hidden> Works offline: turn off your Wi-Fi and try it.</span></p>');
  const welcome = new WelcomeView(engine, () => route());
  const sampleBar = new SampleBar(engine, () => {
    engine.stop();
    // The welcome page is where camera problems are explained.
    if (location.hash === '#how') history.replaceState(null, '', '#monitor');
    route();
    void welcome.start();
  });
  const body = el('div', 'body');
  body.append(sampleBar.el, main);
  app.append(header, body, footer);

  const pages: Record<string, { label: string; view: View }> = {
    monitor: { label: 'Monitor', view: new MonitorView(engine, stage) },
    duo: { label: 'Two Hearts', view: new DuoView(engine, stage) },
    calm: { label: 'Calm Before the Test', view: new CalmView(engine, stage) },
    how: { label: 'How it works', view: new HowView(engine, () => route()) },
    accuracy: { label: 'Accuracy', view: new AccuracyView(engine, stage) },
  };
  const nav = $(header, 'nav');
  for (const [id, { label }] of Object.entries(pages)) {
    const a = el('a', '', label);
    a.href = `#${id}`;
    nav.append(a);
  }

  // A white page turns the laptop screen into a soft front light.
  const light = $<HTMLButtonElement>(header, '.light');
  const setLight = (on: boolean) => {
    document.body.classList.toggle('lit', on);
    light.setAttribute('aria-pressed', String(on));
  };
  light.addEventListener('click', () => setLight(!document.body.classList.contains('lit')));

  const stop = $<HTMLButtonElement>(header, '.stop');
  stop.addEventListener('click', () => {
    engine.stop();
    route();
  });
  engine.onLost = (message) => {
    route();
    welcome.say(message, true);
  };

  let current: View | null = null;
  function route(): void {
    const id = location.hash.slice(1) in pages ? location.hash.slice(1) : 'monitor';
    const next = engine.running || id === 'how' ? pages[id].view : welcome;
    nav.hidden = stop.hidden = light.hidden = !engine.running;
    if (!engine.running) setLight(false);
    nav.querySelectorAll('a').forEach((a) => {
      if (a.hash === `#${id}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (next === current) return;
    current?.hide();
    main.replaceChildren(next.el);
    next.show();
    current = next;
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  route();

  const loop = () => {
    const t = now();
    stage.draw(t);
    current?.update(t);
    sampleBar.update(current === pages.duo.view);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // Fetch the face tracker early so the camera opens straight into tracking.
  // Saving for offline waits its turn, so it never slows down the first start.
  setTimeout(
    () =>
      void engine
        .preload()
        .catch(() => {})
        .then(() => saveForOffline(() => ($(footer, '.saved').hidden = false))),
    600,
  );
}

try {
  boot();
} catch (err) {
  app.replaceChildren(el('p', 'fatal'));
  $(app, '.fatal').textContent = (err as Error).message;
}

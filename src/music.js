import loopUrl from '../assets/shanshenbu-loop.flac?url';
import fallbackUrl from '../assets/shanshenbu-loop.mp3?url';

// Three complete phrases, measured before encoding.
const LOOP_DURATION = 1833618 / 44100;
const BEAT = 60 / 96;
const BAR_NOTES = [45, 48, 43, 46];

function makeLoop(audio) {
  const { sampleRate } = audio;
  const buffer = audio.createBuffer(1, Math.round(16 * BEAT * sampleRate), sampleRate);
  const samples = buffer.getChannelData(0);
  function add(start, duration, render) {
    const offset = Math.round(start * sampleRate);
    const length = Math.round(duration * sampleRate);
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const envelope = Math.min(1, t / 0.005, (duration - t) / 0.025);
      samples[(offset + i) % samples.length] += render(t) * envelope;
    }
  }
  for (const [bar, note] of BAR_NOTES.entries()) {
    const barStart = bar * 4 * BEAT;
    const bass = 440 * 2 ** ((note - 69) / 12);
    for (const beat of [0, 1.5, 2, 3.25]) {
      const start = barStart + beat * BEAT;
      add(start, 0.22, t => 0.42 * Math.sin(2 * Math.PI * (57 * t + 2 * (1 - Math.exp(-42 * t)))) * Math.exp(-18 * t));
      add(start + 0.04, 0.28, t => 0.25 * Math.sin(2 * Math.PI * bass * t) * Math.exp(-9 * t));
    }
    for (const beat of [1, 3]) {
      add(barStart + beat * BEAT, 0.10, t => (Math.random() - 0.5) * 0.36 * Math.exp(-31 * t));
    }
    for (const beat of [0.5, 1.75, 2.5, 3.75]) {
      add(barStart + beat * BEAT, 0.10, t => 0.15 * Math.sin(2 * Math.PI * bass * 8 * t) * Math.exp(-21 * t));
    }
  }
  return buffer;
}

async function loadLoop(audio, url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error('Background music unavailable');
  return audio.decodeAudioData(await response.arrayBuffer());
}

export function createGameMusic(audio, output) {
  const level = audio.createGain();
  const duck = audio.createGain();
  level.gain.value = 0;
  duck.connect(level).connect(output);

  let source;
  let loading;
  let duckUntil = 0;

  function playLoop(buffer, duration = buffer.duration) {
    if (audio.state === 'closed') return;
    const loop = audio.createBufferSource();
    loop.buffer = buffer;
    loop.loop = true;
    loop.loopEnd = Math.min(buffer.duration, duration);
    loop.connect(duck);
    loop.start();
    source = loop;
  }

  function start() {
    if (source || loading) return;
    loading = loadLoop(audio, loopUrl)
      .catch(() => loadLoop(audio, fallbackUrl))
      .then(buffer => playLoop(buffer, LOOP_DURATION), () => playLoop(makeLoop(audio)))
      .catch(() => { /* Retry on the next interaction if playback could not start. */ })
      .finally(() => { loading = null; });
  }

  function setLevel(volume) {
    level.gain.setTargetAtTime(volume, audio.currentTime, 0.10);
  }

  function duckFor(seconds) {
    const now = audio.currentTime;
    duckUntil = Math.max(duckUntil, now + seconds);
    duck.gain.cancelScheduledValues(now);
    duck.gain.setTargetAtTime(0.43, now, 0.009);
    duck.gain.setTargetAtTime(1, duckUntil, 0.095);
  }

  return { start, setLevel, duckFor };
}

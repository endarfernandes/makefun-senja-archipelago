// audio.js — every sound synthesised live with WebAudio: engine hum tracking RPM,
// wind over the airframe, ring chime, stall warning, touchdown thump, success motif.
// No audio files, nothing loaded. Starts on the first user gesture; M mutes.

export function makeAudio() {
  let ctx = null, master = null, engineOsc = null, engineGain = null;
  let windSource = null, windGain = null, windFilter = null;
  let muted = false, stallBeepAt = 0;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch and growl follow RPM.
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    const sub = ctx.createOscillator();
    sub.type = 'square';
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter);
    sub.connect(engineFilter);
    engineFilter.connect(engineGain).connect(master);
    engineOsc.start(); sub.start();
    engineOsc.sub = sub; engineOsc.filter = engineFilter;

    // Wind: looped noise through a bandpass, loudness follows airspeed.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    windSource = ctx.createBufferSource();
    windSource.buffer = noise; windSource.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 700; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    windSource.connect(windFilter).connect(windGain).connect(master);
    windSource.start();
    return true;
  }

  function tone(freq, at, dur, type = 'sine', gain = 0.16) {
    if (!ctx) return;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(master);
    osc.start(at); osc.stop(at + dur + 0.05);
  }

  return {
    unlock() { ensure(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    // Continuous flight sound, called each frame while flying.
    update(rpm, speedMs, stalled) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const freq = 42 + rpm * 96;
      engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
      engineOsc.sub.frequency.setTargetAtTime(freq * 0.5 + 2, t, 0.06);
      engineOsc.filter.frequency.setTargetAtTime(300 + rpm * 900, t, 0.08);
      engineGain.gain.setTargetAtTime(0.028 + rpm * 0.075, t, 0.09);
      windGain.gain.setTargetAtTime(Math.min(0.16, Math.pow(speedMs / 78, 2) * 0.2), t, 0.12);
      windFilter.frequency.setTargetAtTime(480 + speedMs * 13, t, 0.12);
      if (stalled && t > stallBeepAt) {
        stallBeepAt = t + 0.42;
        tone(1180, t, 0.16, 'square', 0.05);
      }
    },
    quiet() {
      if (!ctx) return;
      const t = ctx.currentTime;
      engineGain.gain.setTargetAtTime(0.012, t, 0.15);
      windGain.gain.setTargetAtTime(0, t, 0.15);
    },
    ringChime(combo = 0) {
      if (!ensure()) return;
      const t = ctx.currentTime, base = 660 * Math.pow(1.059, Math.min(combo, 8));
      tone(base, t, 0.34, 'sine', 0.18);
      tone(base * 1.5, t + 0.07, 0.42, 'sine', 0.14);
    },
    thump(hard = false) {
      if (!ensure()) return;
      const t = ctx.currentTime;
      tone(hard ? 58 : 74, t, hard ? 0.5 : 0.3, 'sine', hard ? 0.5 : 0.3);
      tone(140, t, 0.12, 'triangle', 0.12);
    },
    crash() {
      if (!ensure()) return;
      const t = ctx.currentTime;
      tone(46, t, 0.9, 'sawtooth', 0.34);
      tone(92, t + 0.05, 0.7, 'square', 0.16);
    },
    success() {
      if (!ensure()) return;
      const t = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * 0.13, 0.5, 'triangle', 0.17));
    },
    click() {
      if (!ensure()) return;
      tone(880, ctx.currentTime, 0.07, 'triangle', 0.08);
    },
  };
}

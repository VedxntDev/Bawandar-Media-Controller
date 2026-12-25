// Offscreen document. A single output path prevents doubled playback.
// Samples stay here. Only a meter reading and control state reach the popup.
let session;
let meterTimeout;
let idleTimeout;
function releaseWhenIdle() {
  clearTimeout(idleTimeout);
  idleTimeout = setTimeout(() => {
    if (!session) chrome.runtime.sendMessage({ type: "audioIdle" }).catch(() => {});
  }, 5000);
}
releaseWhenIdle();

function stop() {
  if (!session) return;
  const { stream, context } = session;
  session = null;
  clearTimeout(meterTimeout);
  stream.getTracks().forEach((track) => track.stop());
  context.close().catch(() => {});
  releaseWhenIdle();
}

// Keep the signal linear through 80% of full scale. Bend louder peaks
// smoothly toward full scale instead of clipping at the output device.
// WaveShaper inputs are bounded to [-1,1], so reserve 16x headroom.
function peakCurve() {
  const curve = new Float32Array(32769);
  for (let i = 0; i < curve.length; i++) {
    const x = (i - 16384) / 1024;
    const a = Math.abs(x);
    curve[i] = a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
  }
  return curve;
}

function configure({ meter = false, voice = false, bass = false, mono = false, volume = 100 }) {
  volume = Number.isFinite(volume) ? Math.min(600, Math.max(0, volume)) : 100;
  if (!meter && !voice && !bass && !mono && volume === 100) return stop();
  const s = session;
  if (!s) return;
  s.meter = meter;
  s.voice = voice;
  s.bass = bass && !voice;
  s.mono = Boolean(mono);
  s.volume = volume;
  // Attenuate rumble and emphasize consonants, with some headroom.
  const now = s.context.currentTime;
  s.low.gain.setTargetAtTime(voice ? -6 : s.bass ? 8 : 0, now, 0.025);
  s.presence.gain.setTargetAtTime(voice ? 4 : 0, now, 0.025);
  s.output.channelCount = s.mono ? 1 : 2;
  s.output.channelCountMode = s.mono ? "explicit" : "max";
  s.output.gain.setTargetAtTime(((voice ? 0.7 : 1) * volume) / 1600, now, 0.025);
  clearTimeout(meterTimeout);
  if (meter) keepMeterAlive();
}

// Only the meter depends on keeping the popup open.
function keepMeterAlive() {
  clearTimeout(meterTimeout);
  meterTimeout = setTimeout(() => session && configure({ ...session, meter: false }), 3000);
}

async function start(message) {
  if (session) throw Error("Already running");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: message.streamId } },
    video: false,
  });
  try {
    const context = new AudioContext();
    session = { context, stream, tabId: message.tabId, host: message.host };
    const low = context.createBiquadFilter();
    low.type = "lowshelf";
    low.frequency.value = 240;
    const presence = context.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 2600;
    presence.Q.value = 0.85;
    const output = context.createGain();
    output.gain.value = 0;
    const peaks = context.createWaveShaper();
    peaks.curve = peakCurve();
    const analyzer = context.createAnalyser();
    analyzer.fftSize = 2048;
    Object.assign(session, {
      low,
      presence,
      output,
      analyzer,
      buffer: new Float32Array(analyzer.fftSize),
    });
    context
      .createMediaStreamSource(stream)
      .connect(low)
      .connect(presence)
      .connect(output)
      .connect(peaks)
      .connect(analyzer)
      .connect(context.destination);
    stream.getAudioTracks()[0].onended = () => {
      if (session?.stream === stream) stop();
    };
    await context.resume();
    configure(message);
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    stop();
    throw error;
  }
}
function state() {
  if (!session) return {};
  const { tabId, host, meter, voice, analyzer, buffer } = session;
  let db = -60;
  if (meter) {
    analyzer.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (const sample of buffer) sum += sample * sample;
    db = Math.max(-60, Math.min(0, Math.round(10 * Math.log10(sum / buffer.length))));
  }
  return { tabId, host, meter, voice, db, bass: session.bass, mono: !!session.mono, volume: session.volume };
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.target !== "audio" || sender.id !== chrome.runtime.id) return;
  if (msg.action === "start") {
    clearTimeout(idleTimeout);
    start(msg).then(
      () => reply(state()),
      (error) => {
        releaseWhenIdle();
        reply({ error: "Audio stream failed: " + error.message });
      },
    );
    return true;
  }
  if (session && (msg.tabId === session.tabId || msg.action === "stop" && msg.tabId == null)) {
    if (msg.action === "configure") configure(msg);
    if (msg.action === "hideMeter") configure({ ...session, meter: false });
    if (msg.action === "stop") stop();
    if (msg.action === "read" && session?.meter) keepMeterAlive();
  }
  reply(state());
});

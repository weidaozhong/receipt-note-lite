/**
 * 基于 Web Audio API 的零资源复古打印机拟真音效引擎
 * NOTE: 避免引入 MP3/WAV 音频资源文件，保持 Windows 最终安装包在数 MB 级别
 */

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume();
  }
  return sharedAudioContext;
}

/**
 * 播放清脆的机械微动按键声
 */
export function playClickSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(920, now);
  osc.frequency.exponentialRampToValueAtTime(280, now + 0.028);

  gain.gain.setValueAtTime(0.08, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.035);
}

/**
 * 播放热敏打印机步进电机逐行出纸音效
 */
export function playPrintFeedSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  // NOTE: 18 步 × 55ms ≈ 1s，与出纸动画 steps(18) 的节拍严格对齐，声画同步
  const stepCount = 18;
  const stepInterval = 0.055;

  for (let i = 0; i < stepCount; i += 1) {
    const startTime = now + i * stepInterval;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    // 轻微的步进频率抖动模拟真实热敏纸送纸马达
    osc.frequency.setValueAtTime(165 + (i % 3) * 14, startTime);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1350, startTime);
    filter.Q.setValueAtTime(1.6, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.055, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.042);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.045);
  }
}

/**
 * 播放沿金属锯齿撕开热敏纸的爽脆音效
 */
export function playPaperTearSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const duration = 0.22;
  const bufferSize = Math.floor(ctx.sampleRate * duration);
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const output = noiseBuffer.getChannelData(0);

  for (let i = 0; i < bufferSize; i += 1) {
    const progress = i / bufferSize;
    // 前段密集脆响，尾段突然利落收断
    const envelope = progress < 0.78 ? 0.55 + 0.45 * Math.sin(progress * 42) : (1 - progress) * 4;
    output[i] = (Math.random() * 2 - 1) * Math.max(0, envelope);
  }

  const whiteNoise = ctx.createBufferSource();
  whiteNoise.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(2200, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(4200, ctx.currentTime + duration);
  filter.Q.setValueAtTime(1.2, ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.14, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

  whiteNoise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  whiteNoise.start(ctx.currentTime);
}

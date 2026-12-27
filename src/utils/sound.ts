/**
 * 基于 Web Audio API + CC0 实录素材的桌面级拟真交互音效引擎
 * NOTE: 音频素材均来自 Kenney (www.kenney.nl) CC0 1.0 公有领域音效库（可商用免署名），
 * 12 个精简 .wav/.ogg 文件总计约 100 KB，解码后常驻内存实现零延迟、多声道不互相截断的播放。
 */

type SoundAssetKey =
  | 'click'
  | 'switch'
  | 'check'
  | 'feedTick'
  | 'panelOpen'
  | 'panelClose'
  | 'tearFlip'
  | 'tearRip'
  | 'paperShuffle'
  | 'paperArchive'
  | 'paperRestore'
  | 'pin';

const SOUND_URLS: Record<SoundAssetKey, string> = {
  click: '/sounds/click.wav',
  switch: '/sounds/switch.wav',
  check: '/sounds/check.wav',
  feedTick: '/sounds/feed-tick.wav',
  panelOpen: '/sounds/panel-open.wav',
  panelClose: '/sounds/panel-close.wav',
  tearFlip: '/sounds/tear-flip.ogg',
  tearRip: '/sounds/tear-rip.ogg',
  paperShuffle: '/sounds/paper-shuffle.ogg',
  paperArchive: '/sounds/paper-archive.ogg',
  paperRestore: '/sounds/paper-restore.ogg',
  pin: '/sounds/pin.ogg',
};

let sharedAudioContext: AudioContext | null = null;
const decodedBuffers = new Map<SoundAssetKey, AudioBuffer>();
const inflightLoads = new Map<SoundAssetKey, Promise<AudioBuffer | null>>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume().catch(() => undefined);
  }
  return sharedAudioContext;
}

/**
 * 异步加载并解码单个 CC0 音频素材（自动去重并缓存）
 */
function loadSoundBuffer(key: SoundAssetKey): Promise<AudioBuffer | null> {
  const cached = decodedBuffers.get(key);
  if (cached) return Promise.resolve(cached);

  const pending = inflightLoads.get(key);
  if (pending) return pending;

  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);

  const promise = fetch(SOUND_URLS[key])
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => (buf ? ctx.decodeAudioData(buf.slice(0)) : null))
    .then((audioBuf) => {
      if (audioBuf) decodedBuffers.set(key, audioBuf);
      return audioBuf;
    })
    .catch(() => null)
    .finally(() => {
      inflightLoads.delete(key);
    });

  inflightLoads.set(key, promise);
  return promise;
}

/**
 * 预热所有 CC0 音效缓存，保证首次点击即零延迟触发实录材质音色
 */
export function preloadSounds(enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  for (const key of Object.keys(SOUND_URLS) as SoundAssetKey[]) {
    void loadSoundBuffer(key);
  }
}

interface PlayBufferOptions {
  volume?: number;
  rate?: number;
  delay?: number;
  offset?: number;
  duration?: number;
  highpassHz?: number;
}

function scheduleBuffer(ctx: AudioContext, buffer: AudioBuffer, options: PlayBufferOptions = {}): void {
  const { volume = 0.4, rate = 1, delay = 0, offset = 0, duration, highpassHz } = options;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(rate, ctx.currentTime + delay);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, ctx.currentTime + delay);

  if (highpassHz) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(highpassHz, ctx.currentTime + delay);
    source.connect(filter);
    filter.connect(gain);
  } else {
    source.connect(gain);
  }
  gain.connect(ctx.destination);

  const startAt = ctx.currentTime + delay;
  if (duration !== undefined) {
    source.start(startAt, offset, duration);
  } else {
    source.start(startAt, offset);
  }
}

/**
 * 播放已缓存素材；若首次点击时尚未解码完毕，立即异步加载并在兜底时触发轻触合成音
 */
function playSample(
  key: SoundAssetKey,
  options: PlayBufferOptions,
  fallback?: (ctx: AudioContext) => void,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const cached = decodedBuffers.get(key);
  if (cached) {
    scheduleBuffer(ctx, cached, options);
    return;
  }

  void loadSoundBuffer(key).then((buffer) => {
    if (buffer) {
      scheduleBuffer(ctx, buffer, options);
    } else if (fallback) {
      fallback(ctx);
    }
  });
}

/** 兜底轻触按键音（仅在音频文件解码失败时启用） */
function playFallbackClick(ctx: AudioContext): void {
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
 * 播放清脆的机械微动按键声（按钮、格式切换、色块、复制、导出）
 */
export function playClickSound(enabled: boolean): void {
  if (!enabled) return;
  const jitter = 0.97 + Math.random() * 0.06;
  playSample('click', { volume: 0.42, rate: jitter }, playFallbackClick);
}

/**
 * 播放双态拨动开关声（设置开关、半透明切换、快捷键保存、保存编辑）
 */
export function playSwitchSound(enabled: boolean, on = true): void {
  if (!enabled) return;
  playSample('switch', { volume: 0.36, rate: on ? 1.08 : 0.88 }, playFallbackClick);
}

/**
 * 播放抽屉/面板开合声（设置面板展开收起、清空草稿、收起窗口）
 */
export function playPanelSound(enabled: boolean, opening: boolean): void {
  if (!enabled) return;
  playSample(opening ? 'panelOpen' : 'panelClose', { volume: 0.3, rate: opening ? 1.04 : 0.98 }, playFallbackClick);
}

/**
 * 播放待办清单勾选/取消勾选声（完成时明亮上扬，取消时柔和低沉）
 */
export function playCheckSound(enabled: boolean, checked: boolean): void {
  if (!enabled) return;
  playSample('check', { volume: 0.46, rate: checked ? 1.15 : 0.82 }, playFallbackClick);
}

/**
 * 播放图钉置顶/取消置顶的清脆金属锁扣声
 */
export function playPinSound(enabled: boolean, pinned: boolean): void {
  if (!enabled) return;
  playSample('pin', { volume: 0.34, rate: pinned ? 1.18 : 0.86, highpassHz: 420 }, playFallbackClick);
}

/**
 * 播放纸张整理/堆叠/展开/收回的叠纸声
 */
export function playPaperShuffleSound(enabled: boolean, stacking = true): void {
  if (!enabled) return;
  playSample('paperShuffle', { volume: 0.42, rate: stacking ? 0.94 : 1.08 }, playFallbackClick);
}

/**
 * 播放小票归档或删除时的收拢合纸声
 */
export function playArchiveSound(enabled: boolean): void {
  if (!enabled) return;
  playSample('paperArchive', { volume: 0.4, rate: 1.02 }, playFallbackClick);
}

/**
 * 播放从归档恢复、载入打印机重打或撤销时的展纸声
 */
export function playRestoreSound(enabled: boolean): void {
  if (!enabled) return;
  playSample('paperRestore', { volume: 0.4, rate: 1.05 }, playFallbackClick);
}

/**
 * 播放热敏打印机步进电机逐行出纸音效
 * NOTE: 18 步 × 55ms ≈ 1s，将 Kenney CC0 机械步进声与实录纸张滑出底噪叠加，与出纸动画 steps(18) 严密对齐
 */
export function playPrintFeedSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const stepCount = 18;
  const stepInterval = 0.055;
  const feedTick = decodedBuffers.get('feedTick');
  const paperBed = decodedBuffers.get('paperRestore');

  if (paperBed) {
    scheduleBuffer(ctx, paperBed, { volume: 0.22, rate: 0.68, delay: 0.03 });
  } else {
    void loadSoundBuffer('paperRestore');
  }

  if (feedTick) {
    const cadence = [0.95, 1.03, 0.99];
    for (let i = 0; i < stepCount; i += 1) {
      scheduleBuffer(ctx, feedTick, {
        volume: 0.2 + (i % 2) * 0.03,
        rate: cadence[i % cadence.length],
        delay: i * stepInterval,
        highpassHz: 500,
      });
    }
    return;
  }

  // 首次尚未缓存完毕时的兜底步进合成声，同时异步预热素材
  void loadSoundBuffer('feedTick');
  const now = ctx.currentTime;
  for (let i = 0; i < stepCount; i += 1) {
    const startTime = now + i * stepInterval;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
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
 * 播放沿金属锯齿撕开热敏纸的爽脆音效（实录撕裂质感 + 纸张弹离 + 锯齿细脆高频）
 */
export function playPaperTearSound(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const tearRip = decodedBuffers.get('tearRip');
  const tearFlip = decodedBuffers.get('tearFlip');

  if (tearRip) {
    scheduleBuffer(ctx, tearRip, { volume: 0.42, rate: 1.24, highpassHz: 680 });
  } else {
    void loadSoundBuffer('tearRip');
  }

  if (tearFlip) {
    scheduleBuffer(ctx, tearFlip, { volume: 0.46, rate: 1.08, delay: 0.045 });
  } else {
    void loadSoundBuffer('tearFlip');
  }

  // 叠加极轻的锯齿高频擦纸尾音，保留热敏锯齿刀的金属利落感
  const duration = 0.16;
  const bufferSize = Math.floor(ctx.sampleRate * duration);
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const output = noiseBuffer.getChannelData(0);

  for (let i = 0; i < bufferSize; i += 1) {
    const progress = i / bufferSize;
    const envelope = progress < 0.76 ? 0.55 + 0.45 * Math.sin(progress * 42) : (1 - progress) * 4;
    output[i] = (Math.random() * 2 - 1) * Math.max(0, envelope);
  }

  const whiteNoise = ctx.createBufferSource();
  whiteNoise.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(2400, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(4400, ctx.currentTime + duration);
  filter.Q.setValueAtTime(1.3, ctx.currentTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(tearRip || tearFlip ? 0.07 : 0.14, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

  whiteNoise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  whiteNoise.start(ctx.currentTime);
}

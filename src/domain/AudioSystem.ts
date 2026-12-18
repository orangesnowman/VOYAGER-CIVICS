import { base64ToBytes, bytesToBase64, float32ToPcm16, createAudioBufferFromPCM, resampleAudioBuffer } from '../services/audioUtils';

/**
 * Handles all PCM, Float32, and Base64 translations and resampling.
 */
export class PCMConverter {
  static base64ToBytes(base64: string): Uint8Array {
    return base64ToBytes(base64);
  }

  static bytesToBase64(bytes: Uint8Array): string {
    return bytesToBase64(bytes);
  }

  static float32ToPcm16(float32Array: Float32Array): Int16Array {
    return float32ToPcm16(float32Array);
  }

  static createAudioBuffer(ctx: AudioContext, pcmData: Int16Array, sampleRate: number): AudioBuffer {
    return createAudioBufferFromPCM(ctx, pcmData, sampleRate);
  }

  static resample(audioBuffer: AudioBuffer, targetSampleRate: number): Float32Array {
    return resampleAudioBuffer(audioBuffer, targetSampleRate);
  }
}

/**
 * Handles mic capture, input analysis, script processing, and resampling/PCM-encoding.
 */
export class AudioCapture {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private dummyGain: GainNode | null = null;
  private onAudioDataCallback: ((base64Pcm: string) => void) | null = null;
  private frameCounter = 0;
  private isPaused = false;

  constructor() {}

  async start(onAudioData: (base64Pcm: string) => void): Promise<MediaStream> {
    this.onAudioDataCallback = onAudioData;
    this.frameCounter = 0;
    this.isPaused = false;
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        const unsupportedErr = new Error('Microphone capture is not supported in this browser context.');
        unsupportedErr.name = 'NotSupportedError';
        throw unsupportedErr;
      }

      if (!this.stream || !this.stream.active) {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        console.log('[AudioCapture] Mic MediaStream active:', this.stream.id, 'Tracks:', this.stream.getAudioTracks().length);
      }

      if (!this.audioContext || this.audioContext.state === 'closed') {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        this.audioContext = new AudioContextClass();
        console.log('[AudioCapture] Created AudioContext with sampleRate:', this.audioContext.sampleRate);
      }

      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
        console.log('[AudioCapture] Resumed AudioContext');
      }

      if (!this.analyserNode) {
        this.analyserNode = this.audioContext.createAnalyser();
        this.analyserNode.fftSize = 256;
      }

      if (!this.sourceNode) {
        this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
      }

      if (!this.processorNode) {
        this.processorNode = this.audioContext.createScriptProcessor(4096, 1, 1);
        this.processorNode.onaudioprocess = (e) => {
          if (!this.onAudioDataCallback || this.isPaused) return;

          this.frameCounter++;
          const resampled = PCMConverter.resample(e.inputBuffer, 16000);
          const pcm16 = PCMConverter.float32ToPcm16(resampled);
          const pcmBytes = new Uint8Array(pcm16.buffer);
          const base64Data = PCMConverter.bytesToBase64(pcmBytes);

          if (this.frameCounter === 1 || this.frameCounter % 50 === 0) {
            console.log(`[AudioCapture] Frame #${this.frameCounter} processed. Base64 len: ${base64Data.length}, Volume RMS: ${this.getVolume()}`);
          }

          this.onAudioDataCallback(base64Data);
        };

        this.dummyGain = this.audioContext.createGain();
        this.dummyGain.gain.value = 0;

        this.sourceNode.connect(this.processorNode);
        this.sourceNode.connect(this.analyserNode);
        this.processorNode.connect(this.dummyGain);
        this.dummyGain.connect(this.audioContext.destination);
      }

      return this.stream;
    } catch (err) {
      console.warn('[AudioCapture] Mic capture unavailable, continuing without microphone:', err);
      this.stop();
      throw err;
    }
  }

  hasActiveStream(): boolean {
    return Boolean(this.stream && this.stream.active);
  }

  isActive(): boolean {
    return Boolean(this.stream && this.stream.active && !this.isPaused);
  }

  pause(): void {
    this.isPaused = true;
  }

  async resume(allowRestart: boolean = false): Promise<void> {
    this.isPaused = false;
    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume();
      } catch (e) {
        console.warn('[AudioCapture] AudioContext resume notice:', e);
      }
    }
    if (allowRestart && (!this.stream || !this.stream.active) && this.onAudioDataCallback) {
      try {
        await this.start(this.onAudioDataCallback);
      } catch (e) {
        console.warn('[AudioCapture] Re-starting mic stream on resume notice:', e);
      }
    }
  }

  stop(): void {
    this.isPaused = false;
    if (this.processorNode) {
      this.processorNode.disconnect();
      this.processorNode = null;
    }
    if (this.dummyGain) {
      this.dummyGain.disconnect();
      this.dummyGain = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    this.analyserNode = null;
    this.onAudioDataCallback = null;
  }

  getVolume(): number {
    if (!this.analyserNode || this.isPaused || (this.audioContext && this.audioContext.state === 'suspended')) return 0;
    const dataArray = new Uint8Array(this.analyserNode.fftSize);
    this.analyserNode.getByteTimeDomainData(dataArray);
    let sumSquares = 0;
    for (let i = 0; i < dataArray.length; i++) {
      const norm = (dataArray[i] - 128) / 128;
      sumSquares += norm * norm;
    }
    const rms = Math.sqrt(sumSquares / dataArray.length);
    if (rms < 0.015) return 0;
    const scaled = Math.min(100, Math.round(Math.pow((rms - 0.01) * 3.2, 0.7) * 100));
    return Math.max(0, scaled);
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyserNode;
  }

  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }
}

/**
 * Handles audio playback, volume analyzer, audio buffer queue scheduling, and timing.
 */
export class AudioPlayback {
  private audioContext: AudioContext | null = null;
  private analyserNode: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private nextStartTime = 0;
  private playbackChunkCounter = 0;
  private activeSources: Set<AudioBufferSourceNode> = new Set();

  // Initial-turn jitter prebuffer & startup timing guards
  private pendingBuffers: AudioBuffer[] = [];
  private pendingDurationSec = 0;
  private isTurnPrimed = false;
  private prebufferTimer: ReturnType<typeof setTimeout> | null = null;
  private resumePromise: Promise<void> | null = null;
  private generationId = 0;

  // 180 ms prebuffer absorbs observed 100-165 ms live WS jitter; 45 ms lead-in prevents AudioContext wake-up clipping
  private static readonly INITIAL_PREBUFFER_SEC = 0.18;
  private static readonly INITIAL_PREBUFFER_MAX_WAIT_MS = 200;
  private static readonly INITIAL_LEAD_IN_SEC = 0.045;
  private static readonly RECOVERY_LEAD_IN_SEC = 0.02;
  private static readonly STARTUP_FADE_IN_SEC = 0.008;

  constructor() {}

  init(): void {
    if (!this.audioContext || this.audioContext.state === 'closed') {
      try {
        this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      } catch (e) {
        this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.masterGain = this.audioContext.createGain();
      this.masterGain.gain.value = 1;
      // Wire output graph ONCE per AudioContext to avoid per-chunk graph churn
      this.analyserNode.connect(this.masterGain);
      this.masterGain.connect(this.audioContext.destination);
      console.log('[AudioPlayback] Initialized AudioContext for playback. sampleRate:', this.audioContext.sampleRate);
    }
    if (this.audioContext.state === 'suspended') {
      this.ensureResumed();
    }
  }

  private ensureResumed(): Promise<void> {
    if (!this.audioContext || this.audioContext.state === 'running') {
      return Promise.resolve();
    }
    if (!this.resumePromise) {
      this.resumePromise = this.audioContext
        .resume()
        .then(() => {
          console.log('[AudioPlayback] Resumed playback AudioContext');
        })
        .catch(() => {})
        .finally(() => {
          this.resumePromise = null;
        });
    }
    return this.resumePromise;
  }

  private applyStartupFadeIn(buffer: AudioBuffer): void {
    const fadeSamples = Math.min(
      buffer.length,
      Math.max(1, Math.floor(buffer.sampleRate * AudioPlayback.STARTUP_FADE_IN_SEC))
    );
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < fadeSamples; i++) {
        data[i] *= i / fadeSamples;
      }
    }
  }

  private scheduleBufferNow(audioBuffer: AudioBuffer, leadInSec: number): void {
    if (!this.audioContext || this.audioContext.state === 'closed') return;
    const sourceNode = this.audioContext.createBufferSource();
    sourceNode.buffer = audioBuffer;

    if (this.analyserNode) {
      sourceNode.connect(this.analyserNode);
    } else if (this.masterGain) {
      sourceNode.connect(this.masterGain);
    } else {
      sourceNode.connect(this.audioContext.destination);
    }

    this.activeSources.add(sourceNode);
    sourceNode.onended = () => {
      this.activeSources.delete(sourceNode);
      try {
        sourceNode.disconnect();
      } catch {}
    };

    const now = this.audioContext.currentTime;
    const startTime = this.nextStartTime > now + 0.004 ? this.nextStartTime : now + leadInSec;
    sourceNode.start(startTime);
    this.nextStartTime = startTime + audioBuffer.duration;
  }

  private clearPrebufferTimer(): void {
    if (this.prebufferTimer !== null) {
      clearTimeout(this.prebufferTimer);
      this.prebufferTimer = null;
    }
  }

  private flushPendingBuffers(): void {
    this.clearPrebufferTimer();
    if (!this.audioContext || this.pendingBuffers.length === 0) return;

    const gen = this.generationId;
    const runFlush = () => {
      if (gen !== this.generationId || !this.audioContext || this.audioContext.state === 'closed') {
        return;
      }
      if (this.pendingBuffers.length === 0) return;

      const batch = this.pendingBuffers.splice(0, this.pendingBuffers.length);
      this.pendingDurationSec = 0;

      const startingFromIdle = !this.isTurnPrimed || this.audioContext.currentTime >= this.nextStartTime;
      if (startingFromIdle && batch.length > 0) {
        this.applyStartupFadeIn(batch[0]);
      }

      for (let i = 0; i < batch.length; i++) {
        const leadIn =
          i === 0 && startingFromIdle
            ? AudioPlayback.INITIAL_LEAD_IN_SEC
            : AudioPlayback.RECOVERY_LEAD_IN_SEC;
        this.scheduleBufferNow(batch[i], leadIn);
      }
      this.isTurnPrimed = true;
    };

    if (this.audioContext.state === 'suspended') {
      this.ensureResumed().then(runFlush);
    } else {
      runFlush();
    }
  }

  playRawPCM(base64Pcm: string): void {
    this.init();
    if (!this.audioContext) {
      console.error('[AudioPlayback ERROR] Cannot play PCM: audioContext is null');
      return;
    }

    try {
      this.playbackChunkCounter++;
      const pcmBytes = PCMConverter.base64ToBytes(base64Pcm);
      const samplesCount = Math.floor(pcmBytes.byteLength / 2);
      if (samplesCount <= 0) return;

      const pcmData = new Int16Array(pcmBytes.buffer, pcmBytes.byteOffset, samplesCount);
      const audioBuffer = PCMConverter.createAudioBuffer(this.audioContext, pcmData, 24000);

      const now = this.audioContext.currentTime;
      const isIdle =
        !this.isTurnPrimed ||
        (this.activeSources.size === 0 && now >= this.nextStartTime);

      if (isIdle || this.pendingBuffers.length > 0 || this.audioContext.state === 'suspended') {
        if (isIdle) {
          this.isTurnPrimed = false;
        }
        this.pendingBuffers.push(audioBuffer);
        this.pendingDurationSec += audioBuffer.duration;

        if (this.pendingDurationSec >= AudioPlayback.INITIAL_PREBUFFER_SEC) {
          this.flushPendingBuffers();
        } else if (this.prebufferTimer === null) {
          this.prebufferTimer = setTimeout(() => {
            this.flushPendingBuffers();
          }, AudioPlayback.INITIAL_PREBUFFER_MAX_WAIT_MS);
        }
      } else {
        this.scheduleBufferNow(audioBuffer, AudioPlayback.RECOVERY_LEAD_IN_SEC);
      }

      if (this.playbackChunkCounter === 1 || this.playbackChunkCounter % 10 === 0) {
        console.log(
          `[AudioPlayback] Queued PCM chunk #${this.playbackChunkCounter}. Duration: ${audioBuffer.duration.toFixed(3)}s, nextStartTime: ${this.nextStartTime.toFixed(3)}s`
        );
      }
    } catch (err) {
      console.error('[AudioPlayback ERROR] Failed to schedule raw PCM audio playback:', err);
    }
  }

  /** Flushes any buffered initial/tail chunks immediately (e.g., on server turnComplete). */
  flush(): void {
    if (this.pendingBuffers.length > 0) {
      this.flushPendingBuffers();
    }
  }

  isPlaying(): boolean {
    if (!this.audioContext || this.audioContext.state === 'closed') return false;
    return (
      this.pendingBuffers.length > 0 ||
      this.activeSources.size > 0 ||
      this.audioContext.currentTime < this.nextStartTime
    );
  }

  getRemainingPlaybackMs(): number {
    if (!this.audioContext || this.audioContext.state === 'closed') return 0;
    const scheduledRemaining = Math.max(0, this.nextStartTime - this.audioContext.currentTime);
    const totalSec = scheduledRemaining + this.pendingDurationSec;
    return Math.ceil(totalSec * 1000);
  }

  stop(): void {
    this.generationId++;
    this.clearPrebufferTimer();
    this.pendingBuffers = [];
    this.pendingDurationSec = 0;
    this.isTurnPrimed = false;
    this.nextStartTime = 0;
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch (e) {}
    }
    this.activeSources.clear();
  }

  getVolume(): number {
    if (!this.analyserNode) return 0;
    const dataArray = new Uint8Array(this.analyserNode.fftSize);
    this.analyserNode.getByteTimeDomainData(dataArray);
    let sumSquares = 0;
    for (let i = 0; i < dataArray.length; i++) {
      const norm = (dataArray[i] - 128) / 128;
      sumSquares += norm * norm;
    }
    const rms = Math.sqrt(sumSquares / dataArray.length);
    if (rms < 0.015) return 0;
    const scaled = Math.min(100, Math.round(Math.pow((rms - 0.01) * 3.2, 0.7) * 100));
    return Math.max(0, scaled);
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyserNode;
  }

  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  resetTimeline(): void {
    this.isTurnPrimed = false;
    this.nextStartTime = this.audioContext ? this.audioContext.currentTime : 0;
  }
}

/**
 * Handles basic voice activity and inactivity tracking (VAD-lite).
 */
export class VoiceActivityDetector {
  private lastActivityTime = Date.now();

  constructor() {}

  recordActivity(): void {
    this.lastActivityTime = Date.now();
  }

  getInactiveMs(): number {
    return Date.now() - this.lastActivityTime;
  }

  isSpeaking(thresholdMs = 2000): boolean {
    return (Date.now() - this.lastActivityTime) < thresholdMs;
  }

  reset(): void {
    this.lastActivityTime = Date.now();
  }
}

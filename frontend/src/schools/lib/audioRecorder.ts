/** Audio formats in order of preference. Safari on iPhone and iPad records MP4, not WebM. */
const FORMATS = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
];

/** Clear enough for speech, and keeps an hour of class to about 15 MB. */
const BITS_PER_SECOND = 32_000;

export const canRecordAudio = () =>
  typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export interface LessonAudio { file: File; seconds: number }

export interface AudioCapture {
  pause: () => void;
  resume: () => void;
  /** Seconds recorded so far, leaving out pauses. */
  seconds: () => number;
  /** Stops the microphone and returns the audio. Safe to call more than once. */
  stop: () => Promise<LessonAudio>;
}

/**
 * Starts recording this device's microphone. `onInterrupted` runs if the browser ends the
 * recording itself, for example when the microphone is unplugged or permission is withdrawn.
 */
export async function startAudioCapture(onInterrupted: () => void): Promise<AudioCapture> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError') throw new Error('Your browser is blocking the microphone. Allow it in the address bar, then try again.', { cause: err });
    if (name === 'NotFoundError') throw new Error('No microphone was found on this device.', { cause: err });
    throw new Error('The microphone could not be started. Close other apps that may be using it, then try again.', { cause: err });
  }

  const format = FORMATS.find(f => MediaRecorder.isTypeSupported(f.mime));
  let recorder: MediaRecorder;
  const chunks: Blob[] = [];
  let recordedMs = 0;
  let runningSince: number | null = null;
  const bank = () => {
    if (runningSince !== null) recordedMs += Date.now() - runningSince;
    runningSince = null;
  };

  let stopping = false;
  let finish: (audio: LessonAudio) => void;
  const finished = new Promise<LessonAudio>(resolve => { finish = resolve; });

  try {
    recorder = new MediaRecorder(stream, { mimeType: format?.mime, audioBitsPerSecond: BITS_PER_SECOND });
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      bank();
      stream.getTracks().forEach(t => t.stop());
      // Without the codec suffix, which some storage and transcription services reject.
      const type = (recorder.mimeType || format?.mime || 'audio/webm').split(';')[0];
      finish({ file: new File(chunks, `lesson.${format?.ext ?? 'webm'}`, { type }), seconds: Math.round(recordedMs / 1000) });
      if (!stopping) onInterrupted();
    };
    recorder.start(5000);
    runningSince = Date.now();
  } catch (err) {
    stream.getTracks().forEach(t => t.stop());
    throw err;
  }

  return {
    pause: () => { if (recorder.state === 'recording') { recorder.pause(); bank(); } },
    resume: () => { if (recorder.state === 'paused') { recorder.resume(); runningSince = Date.now(); } },
    seconds: () => Math.floor((recordedMs + (runningSince === null ? 0 : Date.now() - runningSince)) / 1000),
    stop: () => {
      stopping = true;
      if (recorder.state !== 'inactive') recorder.stop();
      return finished;
    },
  };
}

export function formatClock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function downloadFile(file: File, name: string) {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

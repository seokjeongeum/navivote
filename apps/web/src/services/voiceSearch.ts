/**
 * Browser / WebView Korean Speech Recognition wrapper (`ko-KR`).
 * Gracefully degrades with a Korean guidance message when unsupported.
 */

interface SpeechRecognitionEventLike {
  results?: ArrayLike<ArrayLike<{ transcript?: string }>>;
}

interface SpeechRecognitionErrorLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isVoiceSearchSupported(): boolean {
  return getRecognitionCtor() !== null;
}

export function startKoreanVoiceSearch(callbacks: {
  onResult: (transcript: string) => void;
  onError: (messageKo: string) => void;
  onEnd?: () => void;
}): () => void {
  const Ctor = getRecognitionCtor();
  if (!Ctor) {
    callbacks.onError('현재 브라우저/WebView에서는 음성 검색이 지원되지 않습니다. 텍스트로 입력해 주세요.');
    callbacks.onEnd?.();
    return () => {};
  }

  const recognition = new Ctor();
  recognition.lang = 'ko-KR';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    callbacks.onEnd?.();
  };

  recognition.onresult = (ev) => {
    const transcript = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
    if (transcript) {
      callbacks.onResult(transcript);
    } else {
      callbacks.onError('음성이 인식되지 않았습니다. 다시 말씀해 주세요.');
    }
    finish();
  };

  recognition.onerror = (ev) => {
    const code = ev.error ?? 'unknown';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      callbacks.onError('마이크 권한이 거부되었습니다. 브라우저 설정에서 마이크를 허용해 주세요.');
    } else if (code === 'no-speech') {
      callbacks.onError('음성이 감지되지 않았습니다.');
    } else if (code !== 'aborted') {
      callbacks.onError(`음성 검색 오류(${code}). 텍스트로 입력해 주세요.`);
    }
    finish();
  };

  recognition.onend = () => {
    finish();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError('음성 인식을 시작할 수 없습니다.');
    finish();
  }

  return () => {
    try {
      recognition.abort();
    } catch {
      // ignore
    }
    finish();
  };
}

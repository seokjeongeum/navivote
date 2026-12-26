export type DriveVoiceCommandType =
  | 'REVOTE'
  | 'GO_HOME'
  | 'GO_WORK'
  | 'NEARBY_FUEL'
  | 'TOGGLE_MUTE'
  | 'MUTE_ON'
  | 'MUTE_OFF'
  | 'END_DRIVE'
  | 'UNKNOWN';

export interface DriveVoiceCommand {
  type: DriveVoiceCommandType;
  rawTranscript: string;
  normalized: string;
  labelKo: string;
}

/**
 * Pure Korean Push-to-Talk driving voice command parser.
 * Maps short hands-free phrases into safe HUD actions with zero network cost.
 */
export function parseKoreanDriveCommand(transcript: string): DriveVoiceCommand {
  const rawTranscript = transcript.trim();
  const normalized = rawTranscript.replace(/[\s.,!?·]+/g, '').toLowerCase();

  if (!normalized) {
    return {
      type: 'UNKNOWN',
      rawTranscript,
      normalized,
      labelKo: '인식된 명령 없음',
    };
  }

  if (/(안내종료|주행종료|내비종료|경로종료|길안내종료|그만|종료)/u.test(normalized)) {
    return { type: 'END_DRIVE', rawTranscript, normalized, labelKo: '안내 종료' };
  }

  if (/(재투표|다시탐색|경로재검색|다시검색|재검색|다시계산|새로고침)/u.test(normalized)) {
    return { type: 'REVOTE', rawTranscript, normalized, labelKo: '경로 재투표' };
  }

  if (/(음소거해제|소리켜|음성켜|안내켜|볼륨켜|말해줘)/u.test(normalized)) {
    return { type: 'MUTE_OFF', rawTranscript, normalized, labelKo: '음성 안내 켜기' };
  }

  if (/(음소거|소리꺼|음성꺼|안내꺼|조용히|무음)/u.test(normalized)) {
    return { type: 'MUTE_ON', rawTranscript, normalized, labelKo: '음성 안내 끄기' };
  }

  if (/(음성토글|소리토글|음소거토글)/u.test(normalized)) {
    return { type: 'TOGGLE_MUTE', rawTranscript, normalized, labelKo: '음성 안내 전환' };
  }

  if (/(주유소|충전소|전기차충전|주차장|근처주유|주변검색|휴게소)/u.test(normalized)) {
    return { type: 'NEARBY_FUEL', rawTranscript, normalized, labelKo: '주변 주유소·충전소 검색' };
  }

  if (/(회사로|회사|출근|직장으로|직장|사무실)/u.test(normalized)) {
    return { type: 'GO_WORK', rawTranscript, normalized, labelKo: '회사로 안내' };
  }

  if (/(집으로|귀가|퇴근|집에가|집가|집)/u.test(normalized)) {
    return { type: 'GO_HOME', rawTranscript, normalized, labelKo: '집으로 안내' };
  }

  return {
    type: 'UNKNOWN',
    rawTranscript,
    normalized,
    labelKo: `알 수 없는 명령: "${rawTranscript}"`,
  };
}

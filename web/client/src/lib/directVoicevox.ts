import type { DatasetId, OnomatopoeiaEntry, JsonObject, SolvedTask, SongDetail } from '@shared/types';
import { cloudVoicevoxUrl, privateFetchOptions, privateSourceSong, voicevoxBaseUrlForDataset } from './localVoicevox';
import {
  buildMemorizationSynthesisPlan,
  buildKaraokeLineTimings,
  memorizationSpeakerId,
  buildOnomatopoeiaLyricsRows,
  createMemorizationScore,
  extractOnomatopoeiaLineCorrects,
  type MemorizationScoreJson,
  type PhraseRange
} from '@shared/memorizationScore';
import { trimWavLeadingFrames } from '@shared/wav';
import {
  applyParodyLyrics,
  convertVVProjToScoreJSON,
  getKeyAdjustment,
  transposeScoreJSON,
  transposeSingQueryJSON,
  type ScoreJson,
  type ScoreNote
} from '@shared/vvproj';

const normalSpeakerId = 3003;
const singingQuerySpeakerId = 6000;

type SynthesisSegment = {
  score: ScoreJson;
  speakerId: number;
  keyShift: number;
  leadingPaddingFrames: number;
};

type WavParts = {
  fmt: Uint8Array;
  data: Uint8Array[];
};

function timeoutSignal(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function postJson(url: string, body: unknown, datasetId: DatasetId, timeoutMs = 60_000, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: timeoutSignal(timeoutMs, signal),
    ...(datasetId === 'browserImport' ? privateFetchOptions : {})
  });

  if (!response.ok) {
    if (datasetId === 'browserImport') throw new Error(`同じPCのVOICEVOXで歌声を生成できませんでした (${response.status})。`);
    const text = await response.text().catch(() => '');
    throw new Error(`VOICEVOX API エラー: ${response.status} ${response.statusText}${text ? ` / ${text}` : ''}`);
  }
  return response;
}

function tuneQuery(query: JsonObject): JsonObject {
  return {
    ...query,
    volumeScale: 1.0,
    outputSamplingRate: 44100,
    outputStereo: true
  };
}

function applyKeyShiftToScore(score: ScoreJson, keyShift: number): ScoreJson {
  let working = score;
  if (keyShift < -12) {
    working = transposeScoreJSON(working, -12);
  }
  if (keyShift < -20) {
    working = transposeScoreJSON(working, -12);
  }
  if (keyShift !== 0) {
    working = transposeScoreJSON(working, -keyShift);
  }
  return working;
}

function splitScore(score: ScoreJson, maxFrames: number): ScoreJson[] {
  const segments: ScoreJson[] = [];
  let current: ScoreNote[] = [];
  let frameSum = 0;

  for (const note of score.notes) {
    current.push({ ...note });
    frameSum += note.frame_length;
    if (frameSum < maxFrames || note.notelen !== 'R') {
      continue;
    }

    current.pop();
    const restFrame = Math.max(1, note.frame_length);
    if (restFrame >= 2) {
      const firstHalf = Math.floor(restFrame / 2);
      const secondHalf = restFrame - firstHalf;
      current.push({ frame_length: firstHalf, key: null, lyric: '', notelen: 'R' });
      segments.push({ notes: current });
      current = [{ frame_length: secondHalf, key: null, lyric: '', notelen: 'R' }];
    } else {
      current.push({ ...note });
      segments.push({ notes: current });
      current = [];
    }
    frameSum = current.reduce((sum, item) => sum + item.frame_length, 0);
  }

  if (current.length > 0) {
    segments.push({ notes: current });
  }
  return segments.length > 0 ? segments : [{ notes: score.notes }];
}

function buildSegments(
  score: ScoreJson,
  tasks: SolvedTask[],
  songTitle: string,
  phraseRanges?: ReadonlyArray<PhraseRange>
): SynthesisSegment[] {
  const keyShift = getKeyAdjustment('ずんだもん', 'ノーマル');
  if (songTitle !== 'オノマトペ' || !phraseRanges?.length) {
    return splitScore(applyKeyShiftToScore(score, keyShift), 2500)
      .map((segment) => ({ score: segment, speakerId: normalSpeakerId, keyShift, leadingPaddingFrames: 0 }));
  }

  const shiftedScore = keyShift !== 0 ? transposeScoreJSON(score, -keyShift) : score;
  return buildMemorizationSynthesisPlan(
    shiftedScore,
    phraseRanges,
    extractOnomatopoeiaLineCorrects(tasks)
  ).map((segment) => ({ ...segment, keyShift }));
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function parseWav(buffer: ArrayBuffer): WavParts {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    throw new Error('VOICEVOXからWAVではないデータが返されました');
  }

  let fmt: Uint8Array | undefined;
  const data: Uint8Array[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (dataStart + size > bytes.length) {
      break;
    }
    if (id === 'fmt ') {
      fmt = bytes.slice(dataStart, dataStart + size);
    } else if (id === 'data') {
      data.push(bytes.slice(dataStart, dataStart + size));
    }
    offset = dataStart + size + (size % 2);
  }

  if (!fmt || data.length === 0) {
    throw new Error('WAVのfmt/dataチャンクを読み取れませんでした');
  }
  return { fmt, data };
}

function writeAscii(output: Uint8Array, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    output[offset + index] = value.charCodeAt(index);
  }
}

function concatWavBuffers(buffers: ArrayBuffer[]): Blob {
  if (buffers.length === 0) {
    throw new Error('連結するWAVがありません');
  }
  if (buffers.length === 1) {
    return new Blob([buffers[0] as ArrayBuffer], { type: 'audio/wav' });
  }

  const parsed = buffers.map(parseWav);
  const fmt = parsed[0]?.fmt;
  if (!fmt) {
    throw new Error('WAVのfmtチャンクを読み取れませんでした');
  }
  const dataLength = parsed.reduce((total, part) => total + part.data.reduce((sum, chunk) => sum + chunk.length, 0), 0);
  const output = new Uint8Array(12 + 8 + fmt.length + 8 + dataLength);
  const view = new DataView(output.buffer);
  writeAscii(output, 0, 'RIFF');
  view.setUint32(4, output.length - 8, true);
  writeAscii(output, 8, 'WAVE');
  writeAscii(output, 12, 'fmt ');
  view.setUint32(16, fmt.length, true);
  output.set(fmt, 20);

  const dataHeaderOffset = 20 + fmt.length;
  writeAscii(output, dataHeaderOffset, 'data');
  view.setUint32(dataHeaderOffset + 4, dataLength, true);
  let dataOffset = dataHeaderOffset + 8;
  for (const part of parsed) {
    for (const chunk of part.data) {
      output.set(chunk, dataOffset);
      dataOffset += chunk.length;
    }
  }
  return new Blob([output], { type: 'audio/wav' });
}

async function synthesizeSegment(segment: SynthesisSegment, baseUrl: string, datasetId: DatasetId, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (baseUrl === cloudVoicevoxUrl) {
    const response = await fetch(baseUrl + '/segment', {
      ...privateFetchOptions, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score: segment.score, speakerId: segment.speakerId, keyShift: segment.keyShift }),
      signal: timeoutSignal(150_000, signal)
    });
    if (!response.ok) throw new Error(`クラウドで歌声を生成できませんでした (${response.status})。`);
    return response.arrayBuffer();
  }
  const queryResponse = await postJson(
    `${baseUrl}/sing_frame_audio_query?speaker=${singingQuerySpeakerId}`,
    segment.score,
    datasetId, undefined, signal
  );
  let query = (await queryResponse.json()) as JsonObject;
  if (segment.keyShift !== 0) {
    query = transposeSingQueryJSON(query, segment.keyShift);
  }
  query = tuneQuery(query);

  const wavResponse = await postJson(
    `${baseUrl}/frame_synthesis?speaker=${segment.speakerId}`,
    query,
    datasetId,
    120_000, signal
  );
  return wavResponse.arrayBuffer();
}

export async function checkDirectVoicevox(baseUrlRaw: string, datasetId: DatasetId, signal?: AbortSignal): Promise<Response> {
  const baseUrl = voicevoxBaseUrlForDataset(baseUrlRaw, datasetId);
  return fetch(`${baseUrl}/version`, {
    cache: 'no-store',
    redirect: 'error',
    signal,
    ...(datasetId === 'browserImport' ? privateFetchOptions : {})
  });
}

export async function synthesizeDirectVoicevox(
  song: SongDetail,
  tasks: SolvedTask[],
  baseUrlRaw: string,
  datasetId: DatasetId
): Promise<Blob> {
  const baseUrl = voicevoxBaseUrlForDataset(baseUrlRaw, datasetId);
  if (datasetId === 'browserImport' && buildOnomatopoeiaLyricsRows(tasks).length !== 4) {
    throw new Error('歌声生成には選ばれた4問すべての歌唱読みが必要です。');
  }
  let score: ScoreJson;
  let phraseRanges: PhraseRange[] | undefined;
  const selectedBaseScoreUrl = datasetId === 'browserImport'
    ? privateSourceSong(song).scoreUrl
    : song.sourceSong?.scoreUrl ?? song.baseScoreUrl;
  if (song.mode === 'onomatopoeiaQuiz' && selectedBaseScoreUrl) {
    const scoreResponse = await fetch(selectedBaseScoreUrl, datasetId === 'browserImport' ? privateFetchOptions : undefined);
    if (!scoreResponse.ok) {
      throw new Error('曲の基礎Scoreデータを読み込めませんでした');
    }
    const text = (await scoreResponse.text()).replace(/^\uFEFF/, '');
    const generated = createMemorizationScore(
      buildOnomatopoeiaLyricsRows(tasks),
      JSON.parse(text) as MemorizationScoreJson
    );
    score = generated.score;
    phraseRanges = generated.phraseRanges;
  } else {
    const vvprojResponse = await fetch(song.vvprojUrl);
    if (!vvprojResponse.ok) {
      throw new Error('曲のvvprojデータを読み込めませんでした');
    }
    const vvproj = await vvprojResponse.json() as unknown;
    score = convertVVProjToScoreJSON(applyParodyLyrics(vvproj, tasks), 0);
  }
  const segments = buildSegments(score, tasks, song.title, phraseRanges);
  const wavs: ArrayBuffer[] = [];
  let processedPaddingFrames = 0;

  for (const segment of segments) {
    const wav = await synthesizeSegment(segment, baseUrl, datasetId);
    const trimmed = trimWavLeadingFrames(
      new Uint8Array(wav),
      segment.leadingPaddingFrames,
      processedPaddingFrames
    );
    wavs.push(trimmed.buffer.slice(trimmed.byteOffset, trimmed.byteOffset + trimmed.byteLength) as ArrayBuffer);
    processedPaddingFrames += segment.leadingPaddingFrames;
  }
  return concatWavBuffers(wavs);
}

/** One public quiz owns one serial queue, including while the loading screen is mounted. */
export function createQuizAudioRound(song: SongDetail, questions: OnomatopoeiaEntry[], datasetId: DatasetId, url: string) {
  const controller = new AbortController();
  const { signal } = controller;
  const audio = new Map<number, ArrayBuffer>();
  const verdicts = new Map<number, boolean>();
  let queue = Promise.resolve();
  let prepared: ReturnType<typeof prepare> | undefined;
  let failure: unknown;
  let report: ((count: number) => void) | undefined;

  async function prepare() {
    if (questions.length !== 4 || questions.some(question => !question.singingReading)) {
      throw new Error('4問すべてに歌唱読みが必要です。');
    }
    const baseUrl = voicevoxBaseUrlForDataset(url, datasetId);
    const scoreUrl = datasetId === 'browserImport' ? privateSourceSong(song).scoreUrl : song.sourceSong?.scoreUrl;
    if (!scoreUrl) throw new Error('基礎楽譜がありません。');
    const response = await fetch(scoreUrl, { ...privateFetchOptions, signal: timeoutSignal(60_000, signal) });
    if (!response.ok) throw new Error('基礎楽譜を読み込めませんでした。');
    const rows = questions.map(q => [q.word, q.singingReading!] as const);
    const { score, lineRanges } = createMemorizationScore(rows, await response.json());
    if (lineRanges.length !== questions.length) throw new Error('曲に4つの例文を収められませんでした。');
    const keyShift = getKeyAdjustment('ずんだもん', 'ノーマル');
    const shifted = transposeScoreJSON(score, -keyShift);
    const normal = buildMemorizationSynthesisPlan(shifted, lineRanges, []);
    let priorPadding = 0;
    const segments = normal.map(segment => {
      const result = { ...segment, keyShift, priorPadding };
      priorPadding += segment.leadingPaddingFrames;
      return result;
    });
    return { score, segments, lineRanges, baseUrl };
  }

  function plan() {
    prepared ??= prepare().catch(error => { prepared = undefined; throw error; });
    return prepared;
  }
  void plan().catch(() => {}); // A transient score fetch can be retried on settlement.

  function enqueue(index: number, correct: boolean) {
    queue = queue.then(async () => {
      signal.throwIfAborted();
      const { baseUrl, segments } = await plan();
      const segment = segments[index];
      const wav = await synthesizeSegment({ ...segment, speakerId: memorizationSpeakerId(correct) }, baseUrl, datasetId, signal);
      signal.throwIfAborted();
      const trimmed = trimWavLeadingFrames(new Uint8Array(wav), segment.leadingPaddingFrames, segment.priorPadding);
      audio.set(index, trimmed.buffer as ArrayBuffer);
      report?.(audio.size);
    }).catch(error => { failure = error; });
  }

  return {
    questions,
    settle(index: number, correct: boolean) {
      if (signal.aborted || verdicts.has(index)) return;
      verdicts.set(index, correct);
      enqueue(index, correct);
    },
    async finish(fullLyrics: string, progress: (count: number) => void) {
      if (verdicts.size !== questions.length) throw new Error('回答がすべて確定していません。');
      report = progress;
      progress(audio.size);
      await queue;
      signal.throwIfAborted();
      if (audio.size !== questions.length) throw failure ?? new Error('歌声を生成できませんでした。');
      const { score, lineRanges } = await plan();
      const lines = fullLyrics.replace(/[{}]/g, '').split('\n').filter(Boolean);
      return [concatWavBuffers(questions.map((_, i) => audio.get(i)!)),
        buildKaraokeLineTimings(score, lineRanges, undefined, lines)] as const;
    },
    retry() {
      for (const [index, correct] of verdicts) if (!audio.has(index)) enqueue(index, correct);
    },
    cancel() { controller.abort(); audio.clear(); }
  };
}

export type QuizAudioRound = ReturnType<typeof createQuizAudioRound>;

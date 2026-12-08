import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { buildOnomatopoeiaTasks } from '@shared/gameLogic';
import { memorizationSourceSongs } from '@shared/memorizationSongs';
import type { OnomatopoeiaEntry, SongDetail } from '@shared/types';
import type { ScoreJson } from '@shared/vvproj';
import { cloudVoicevoxUrl } from '../src/lib/localVoicevox';
import { createQuizAudioRound, synthesizeDirectVoicevox } from '../src/lib/directVoicevox';

const source = memorizationSourceSongs.find(song => song.title === '幸せなら手をたたこう')!;
const scoreJson = readFileSync('assets/score/' + source.scoreFileName, 'utf8').replace(/^\uFEFF/, '');
const song = { title: 'オノマトペ', mode: 'onomatopoeiaQuiz', sourceSong: source } as SongDetail;
const questions = ['あしたはあめ', 'かさをさそう', 'そらをみよう', 'いえにかえる'].map(reading =>
  ({ word: reading, reading, answer: reading, singingReading: reading }) as OnomatopoeiaEntry);
const correct = [true, false, true, false];
const lines = questions.map(q => q.word).join('\n');

function wav(score: ScoreJson) {
  // PCM with a distinct sample value for each lyric and the engine's frame duration.
  const pcm: number[] = [];
  let frames = 0;
  for (const note of score.notes) {
    frames += note.frame_length;
    const end = Math.round(frames * 44100 / 93.75);
    while (pcm.length < end) pcm.push(note.lyric.charCodeAt(0) || 0);
  }
  const bytes = Buffer.alloc(44 + 2 * pcm.length);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24); bytes.writeUInt32LE(88200, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(bytes.length - 44, 40);
  pcm.forEach((value, index) => bytes.writeUInt16LE(value, 44 + 2 * index));
  return new Response(new Uint8Array(bytes));
}

function mockEngine(handler: (score: ScoreJson) => Response | Promise<Response>) {
  vi.stubGlobal('window', { location: { hostname: 'hachi-mori.github.io' } });
  const render = vi.fn(handler);
  const speakers: number[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.endsWith('.json')) return new Response(scoreJson);
    expect(url).toBe(cloudVoicevoxUrl + '/segment');
    const segment = JSON.parse(String(options.body));
    speakers.push(segment.speakerId);
    return render(segment.score);
  });
  return { render, speakers };
}
afterEach(() => vi.unstubAllGlobals());

it('queues four fast settlements behind one request and matches the previous full-song PCM', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const { render, speakers } = mockEngine(async score => { await gate; return wav(score); });
  const round = createQuizAudioRound(song, questions, 'browserImport', cloudVoicevoxUrl);
  round.settle(0, true);
  await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
  round.settle(0, true);
  for (let i = 1; i < 4; i++) round.settle(i, correct[i]);
  const progress = vi.fn();
  const result = round.finish(lines, progress);
  expect(render).toHaveBeenCalledTimes(1);
  release();
  const [blob, timings] = await result;
  expect(speakers).toEqual([3003, 3076, 3003, 3076]);
  expect(progress.mock.calls.flat()).toEqual([0, 1, 2, 3, 4]);
  expect(timings).toHaveLength(4);
  const tasks = questions.flatMap((q, i) => buildOnomatopoeiaTasks(q, q.answer, correct[i]));
  const baseline = await synthesizeDirectVoicevox(song, tasks, cloudVoicevoxUrl, 'browserImport');
  expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(await baseline.arrayBuffer()))).toBe(true);
});

it('reuses successful segments and places a retried second line back in its original position', async () => {
  const { render } = mockEngine(wav);
  render.mockImplementationOnce(wav).mockImplementationOnce(() => new Response('', { status: 503 }));
  const round = createQuizAudioRound(song, questions, 'browserImport', cloudVoicevoxUrl);
  correct.forEach((value, i) => round.settle(i, value));
  await expect(round.finish(lines, vi.fn())).rejects.toThrow('503');
  round.retry();
  const [blob] = await round.finish(lines, vi.fn());
  expect(render).toHaveBeenCalledTimes(5);
  expect(render.mock.calls[4]).toEqual(render.mock.calls[1]);
  const tasks = questions.flatMap((q, i) => buildOnomatopoeiaTasks(q, q.answer, correct[i]));
  const baseline = await synthesizeDirectVoicevox(song, tasks, cloudVoicevoxUrl, 'browserImport');
  expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(await baseline.arrayBuffer()))).toBe(true);
});

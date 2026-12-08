// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://hachi-mori.github.io/SingLink-Parody-Song-Maker/"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OnomatopoeiaEntry, SongDetail, SongInfo } from '@shared/types';
import { App } from '../src/App';
import { LanguageProvider } from '../src/lib/i18n';

const api = vi.hoisted(() => ({
  fetchSongs: vi.fn(), fetchSongDetail: vi.fn(), checkVoicevox: vi.fn(),
  synthesizeSong: vi.fn(), previewLyrics: vi.fn()
}));
const history = vi.hoisted(() => ({
  saveGeneratedTrack: vi.fn(), listGeneratedTracks: vi.fn(), deleteGeneratedTrack: vi.fn()
}));
const sound = vi.hoisted(() => ({ enabled: false, toggle: vi.fn(), play: vi.fn() }));
const quizAudio = vi.hoisted(() => ({ settle: vi.fn(), finish: vi.fn(), cancel: vi.fn() }));
vi.mock('../src/lib/directVoicevox', () => ({
  createQuizAudioRound: (_song: SongDetail, questions: OnomatopoeiaEntry[]) => ({ ...quizAudio, questions })
}));
vi.mock('../src/lib/api', () => api);
vi.mock('../src/lib/historyDb', () => history);
vi.mock('../src/lib/soundEffectsContext', () => ({ useSoundEffects: () => sound }));
vi.mock('../src/lib/demo', () => ({ loadDemoBundle: vi.fn() }));

// All teaching text is synthetic. App, TitleScreen, the importer and the quiz
// screen are real; only network, audio and history boundaries are mocked.
function fixedSet(name: 'A' | 'B' | 'C') {
  const answers = name === 'A' ? ['ああ', 'いい', 'うう', 'ええ'] : ['かか', 'きき', 'くく', 'けけ'];
  return {
    format: 'singlink-experience-set', version: 1, setId: `fixture-${name}`, title: `架空セット${name}`,
    entries: answers.map((answer, index) => ({
      id: `fixture-${name}-${index}`, answer, explanation: `架空の意味${name}-${index}`,
      questionText: `架空${name} ○○ の例文${index + 1}。`,
      displayText: `架空${name} ${answer} の例文${index + 1}。`,
      singingReading: 'かくうのれいぶん', choices: ['ささ', answer, 'しし']
    }))
  };
}

const songInfo: SongInfo = {
  id: 'synthetic-quiz', title: '架空のオノマトペクイズ', mode: 'onomatopoeiaQuiz',
  vvprojFileName: 'synthetic.vvproj', vvprojUrl: '/synthetic.vvproj'
};
const publicEntries: OnomatopoeiaEntry[] = Array.from({ length: 335 }, (_, index) => ({
  word: `public-${index}`, reading: `public-${index}`, answer: `public-${index}`,
  explanation: `架空の公開教材の意味${index}`,
  questionText: `架空の公開教材 ○○ の例文${index}。`,
  displayText: `架空の公開教材 public-${index} の例文${index}。`, singingReading: 'かくうのれいぶん'
}));
const publicSong: SongDetail = { ...songInfo, problems: [], onomatopoeiaEntries: publicEntries };

let host: HTMLDivElement;
let root: Root | undefined;
let network: ReturnType<typeof vi.fn>;
let databaseOpen: ReturnType<typeof vi.fn>;

function element<T extends Element>(selector: string): T {
  const result = host.querySelector<T>(selector);
  if (!result) throw new Error(`Expected rendered element: ${selector}`);
  return result;
}
function button(name: string): HTMLButtonElement {
  const result = [...host.querySelectorAll('button')].find((candidate) =>
    (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === name);
  if (!result) throw new Error(`Expected rendered button: ${name}`);
  return result;
}
async function click(target: HTMLButtonElement) {
  await act(async () => { target.click(); });
}
async function select(selector: string, value: string) {
  await act(async () => {
    const target = element<HTMLSelectElement>(selector);
    target.value = value;
    target.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function mountApp() {
  root = createRoot(host);
  await act(async () => { root!.render(createElement(LanguageProvider, null, createElement(App))); });
  expect(element<HTMLSelectElement>('#song-select').options).toHaveLength(2);
}
async function importFile(value: unknown, name = 'synthetic-set.json') {
  const text = JSON.stringify(value);
  const file = new File([text], name, { type: 'application/json' });
  // jsdom File has bytes, name, type and size but no Blob.text implementation.
  // Provide the browser API on this synthetic File; do not mock the importer.
  Object.defineProperty(file, 'text', { value: async () => text });
  await act(async () => {
    const input = element<HTMLInputElement>('#dataset-file');
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(element<HTMLInputElement>('#dataset-file').disabled).toBe(false);
}
async function startQuiz() {
  await click(button('スタート'));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(host.querySelector('.game-question-example')).not.toBeNull();
}
function expectFixedQuestion(value: ReturnType<typeof fixedSet>, index = 0) {
  const expected = value.entries[index]!;
  expect(element('.game-question-example').textContent).toBe(expected.questionText);
  expect([...host.querySelectorAll('.choice-grid button')].map((choice) => choice.textContent?.trim()))
    .toEqual(expected.choices.map((choice, position) => `${position + 1} ${choice}`));
  expect(element('.game-hud small').textContent).toBe(value.title);
  expect(element('.game-progress').textContent).toBe(`${index + 1} / 4`);
}
function expectImportedTitle(value: ReturnType<typeof fixedSet>) {
  const datasets = element<HTMLSelectElement>('#dataset-select');
  expect(datasets.value).toBe('browserImport');
  expect(datasets.selectedOptions[0]?.textContent).toBe(value.title);
  expect(element('.dataset-import-panel [role="status"]').textContent).toBe(`${value.title}：4問を読み込みました`);
  expect(element('.dataset-import-panel').querySelectorAll('p')).toHaveLength(1);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  network = vi.fn(() => { throw new Error('Unexpected network access in App integration test'); });
  databaseOpen = vi.fn(() => { throw new Error('Unexpected IndexedDB access in App integration test'); });
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('indexedDB', { open: databaseOpen });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  api.fetchSongs.mockResolvedValue([songInfo]);
  api.fetchSongDetail.mockResolvedValue(publicSong);
  api.checkVoicevox.mockResolvedValue({ ok: false, message: 'Synthetic offline status' });
  host = document.createElement('div');
  document.body.append(host);
  await mountApp();
});

afterEach(async () => {
  if (root) await act(async () => { root!.unmount(); });
  root = undefined;
  host.remove();
  expect(network).not.toHaveBeenCalled();
  expect(databaseOpen).not.toHaveBeenCalled();
  expect(history.saveGeneratedTrack).not.toHaveBeenCalled();
  expect(history.listGeneratedTracks).not.toHaveBeenCalled();
  expect(history.deleteGeneratedTrack).not.toHaveBeenCalled();
  expect(api.synthesizeSong).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const cloudUrl = 'https://singlink-voicevox.nitsc-proclub.workers.dev';

describe('App experience-set import and selection lifecycle', () => {
  it.each(['prompt', 'denied', undefined])('makes no connection on reload or blur when permission is %s', async (state) => {
    const query = vi.fn().mockResolvedValue({ state });
    vi.stubGlobal('navigator', { permissions: { query } });
    await act(async () => { root!.unmount(); });
    await mountApp();
    const panel = element('.voicevox-panel');
    expect(panel.querySelector('[role="status"]')).toBeNull();
    expect(host.textContent).not.toContain('保存した曲');
    expect(element<HTMLSelectElement>('#voicevox-mode').value).toBe('cloud');
    await select('#voicevox-mode', 'local');
    expect(panel.querySelector('input')).toBeNull();
    const input = element<HTMLSelectElement>('#voicevox-mode');
    await act(async () => { input.focus(); input.blur(); });
    expect(api.checkVoicevox).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('keeps the local connection after switching modes and does not recheck on Start', async () => {
    await importFile(fixedSet('A'));
    api.checkVoicevox.mockResolvedValueOnce({ ok: true, version: '0.25.1' });
    await select('#voicevox-mode', 'local');
    await click(button('VOICEVOXに接続'));
    expect(api.checkVoicevox).toHaveBeenCalledExactlyOnceWith('http://localhost:50021', 'browserImport');
    expect(element('.voicevox-panel [role="status"]').textContent).toContain('VOICEVOXにつながりました (0.25.1)');

    await startQuiz();
    expect(api.checkVoicevox).toHaveBeenCalledTimes(1);
  });

  it('silently connects on Start and begins the quiz while the check is pending', async () => {
    let finish!: (status: { ok: boolean }) => void;
    api.checkVoicevox.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));

    await importFile(fixedSet('A'));
    expect(host.querySelector('#voicevox-start-help')).toBeNull();
    expect(api.checkVoicevox).not.toHaveBeenCalled();
    await startQuiz();
    expect(api.checkVoicevox).toHaveBeenCalledExactlyOnceWith(cloudUrl, 'browserImport');
    await act(async () => { finish({ ok: true }); });
  });

  it('shows a short connection result and retries with the same button', async () => {
    let finish!: (status: { ok: boolean; failure: string }) => void;
    await select('#voicevox-mode', 'local');
    api.checkVoicevox.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await click(button('VOICEVOXに接続'));
    expect(api.checkVoicevox).toHaveBeenCalledExactlyOnceWith('http://localhost:50021', 'browserImport');
    expect(element('.voicevox-panel [role="status"]').textContent).toContain('VOICEVOXを確認しています');
    await act(async () => { finish({ ok: false, failure: 'timeout' }); });
    expect(element('.voicevox-panel [role="status"]').textContent).toContain('VOICEVOXに接続できませんでした');
    api.checkVoicevox.mockResolvedValueOnce({ ok: true, version: '0.25.1' });
    await click(button('VOICEVOXに接続'));
    expect(api.checkVoicevox).toHaveBeenLastCalledWith('http://localhost:50021', 'browserImport');
    expect(element('.voicevox-panel [role="status"]').textContent).toContain('VOICEVOXにつながりました (0.25.1)');
  });

  it('discards a late check from a previously selected dataset', async () => {
    let finish!: (status: { ok: boolean }) => void;
    api.checkVoicevox.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await click(button('VOICEVOXに接続'));
    await importFile(fixedSet('A'));
    await act(async () => { finish({ ok: true }); });
    expect(host.querySelector('.voicevox-panel [role="status"]')).toBeNull();
    expect(api.checkVoicevox).toHaveBeenCalledExactlyOnceWith(cloudUrl, 'browserImport');
  });

  it('loads a synthetic File through the real title and advances fixed questions and choices in the real quiz', async () => {
    const a = fixedSet('A');
    await importFile(a);
    expectImportedTitle(a);
    await startQuiz();
    expectFixedQuestion(a);
    await click(element<HTMLButtonElement>('.choice-grid button:nth-child(2)'));
    expect(quizAudio.settle).toHaveBeenCalledExactlyOnceWith(0, true);
    expect(element('.feedback-panel h2').textContent).toBe('せいかい！');
    expect(host.querySelector('.feedback-answer-selected')).toBeNull();
    expect(element('.feedback-answer-correct p').textContent).toBe(a.entries[0]!.explanation);
    await click(button('つぎへ'));
    expectFixedQuestion(a, 1);
    expect(api.fetchSongDetail).not.toHaveBeenCalled();
  });

  it('pairs each wrong and correct answer with its own meaning in the immediate feedback', async () => {
    const a = fixedSet('A');
    const [correct, selected] = a.entries;
    correct!.choices[0] = selected!.answer;
    await importFile(a);
    await startQuiz();
    await click(element<HTMLButtonElement>('.choice-grid button:nth-child(1)'));
    expect(element('.feedback-label').textContent).toBe('もんだい:');
    expect(element('.feedback-answer-selected strong').textContent).toBe(selected!.answer);
    expect(element('.feedback-answer-selected p').textContent).toBe(selected!.explanation);
    expect(element('.feedback-answer-correct strong').textContent).toBe(correct!.answer);
    expect(element('.feedback-answer-correct p').textContent).toBe(correct!.explanation);
  });

  it('replaces A with B and starts B at question one without A answers or round state', async () => {
    const a = fixedSet('A');
    const b = fixedSet('B');
    await importFile(a, 'A.json');
    await startQuiz();
    await click(element<HTMLButtonElement>('.choice-grid button:nth-child(1)'));
    expect(element('.feedback-panel h2').textContent).toBe('ふせいかい');
    expect(element('.feedback-answer-selected p').textContent).toBe('この教材には意味の説明がありません。');
    await click(button('つぎへ'));
    expectFixedQuestion(a, 1);
    await click(button('タイトルへ'));
    await importFile(b, 'B.json');
    expectImportedTitle(b);
    expect(host.textContent).not.toContain(a.title);
    await startQuiz();
    expectFixedQuestion(b);
    expect(host.querySelector('.feedback-panel')).toBeNull();
    expect(api.fetchSongDetail).not.toHaveBeenCalled();
  });

  it.each([
    ['answer absent from choices', (value: ReturnType<typeof fixedSet>) => { value.entries[0]!.choices[1] = 'すす'; }],
    ['duplicate choices', (value: ReturnType<typeof fixedSet>) => { value.entries[0]!.choices[2] = value.entries[0]!.choices[0]!; }],
    ['fewer than four questions', (value: ReturnType<typeof fixedSet>) => { value.entries.pop(); }]
  ] as const)('keeps the previous complete set after an invalid File: %s', async (_name, mutate) => {
    const b = fixedSet('B');
    await importFile(b, 'valid-B.json');
    const invalid = fixedSet('A');
    mutate(invalid);
    await importFile(invalid, 'invalid-A.json');
    expect(element('[role="alert"]').textContent).toContain('教材JSONの形式が正しくありません');
    expectImportedTitle(b);
    await startQuiz();
    expectFixedQuestion(b);
  });

  it('requires a JSON import even on the demo URL and offers only the session melody', async () => {
    await act(async () => { root!.unmount(); });
    window.history.replaceState({}, '', '?demo=1');
    await mountApp();
    expect(button('スタート').disabled).toBe(true);
    expect(element<HTMLSelectElement>('#dataset-select').options).toHaveLength(0);
    expect(Array.from(element<HTMLSelectElement>('#source-song-select').options, option => option.text))
      .toEqual(['幸せなら手をたたこう']);
    const b = fixedSet('B');
    await importFile(b);
    expect(Array.from(element<HTMLSelectElement>('#dataset-select').options, option => option.value))
      .toEqual(['browserImport']);
    await startQuiz();
    expectFixedQuestion(b);
    expect(api.fetchSongDetail).not.toHaveBeenCalled();
  });

  it('plays bundled sets in any order across visits and removes the saved bundle', async () => {
    const sets = [fixedSet('A'), fixedSet('B'), fixedSet('C')];
    const bundle = { format: 'singlink-experience-set-bundle', version: 1, sets };
    await importFile(bundle);
    await importFile({ ...bundle, sets: [sets[0], sets[0]] });
    expect(element('[role="alert"]').textContent).toContain('教材JSONの形式');
    for (const index of [2, 0, 1]) {
      const picker = element<HTMLSelectElement>('#dataset-select');
      expect(Array.from(picker.options, option => option.text)).toEqual(sets.map(set => set.title));
      expect(picker.disabled).toBe(false);
      await select('#dataset-select', picker.options[index]!.value);
      await startQuiz();
      expectFixedQuestion(sets[index]!);
      await click(button('タイトルへ'));
      await act(async () => { root!.unmount(); });
      await mountApp();
    }
    await click(button('教材を外す'));
    await act(async () => { root!.unmount(); });
    await mountApp();
    expect(button('スタート').disabled).toBe(true);
  });

  it('clears the imported material with the real restore-original button', async () => {
    await importFile(fixedSet('A'));
    await click(button('教材を外す'));
    const datasets = element<HTMLSelectElement>('#dataset-select');
    expect(datasets.options).toHaveLength(0);
    expect(button('スタート').disabled).toBe(true);
    expect(host.querySelector('.dataset-import-panel [role="status"]')).toBeNull();
    expect(host.textContent).not.toContain('架空セットA');
    expect(api.fetchSongDetail).not.toHaveBeenCalled();
  });

  it('discards imported material on unmount/remount and requires another import', async () => {
    await importFile(fixedSet('B'));
    expectImportedTitle(fixedSet('B'));
    await act(async () => { root!.unmount(); });
    root = undefined;
    await mountApp();
    const datasets = element<HTMLSelectElement>('#dataset-select');
    expect(datasets.options).toHaveLength(0);
    expect(button('スタート').disabled).toBe(true);
    expect(host.querySelector('.dataset-import-panel [role="status"]')).toBeNull();
    expect(host.textContent).not.toContain('架空セットB');
    expect(host.querySelector('.game-question-example')).toBeNull();
  });
});

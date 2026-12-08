import type { DatasetId, ExperienceSetInfo, OnomatopoeiaEntry, QuizDataset } from '@shared/types';

export const original335Dataset: QuizDataset = {
  id: 'original335',
  label: '自作オノマトペ335語',
  localOnly: false,
  supportsEnglish: true
};

export const browserImportDataset: QuizDataset = {
  id: 'browserImport',
  label: 'このタブのインポート教材',
  localOnly: true,
  supportsEnglish: false
};

export const importLimits = {
  bytes: 2 * 1024 * 1024,
  minEntries: 4,
  maxEntries: 1000,
  answerCharacters: 80,
  textCharacters: 2000,
  textItems: 16
} as const;

export const privateDatasetNotice = '単体の教材はこのタブで扱い、複数セットをまとめた教材はこのブラウザに保存します。歌声生成時は選択した接続先に音符と歌唱用の読みを送信し、生成した音声・歌詞はこのブラウザ内の履歴に保存します。教材の解除・再読み込みでは履歴は消えません。履歴画面から個別に削除できます。';
export const localVoicevoxNotice = '公開ページから同じPCのVOICEVOXへの接続には、ブラウザのローカルネットワーク許可やVOICEVOXのCORS設定が必要な場合があります。接続できなくてもクイズは利用できます。接続先は http://localhost:50021、http://127.0.0.1:50021、http://[::1]:50021 のみです。';

export function supportsEnglishForDataset(datasetId: DatasetId): boolean {
  return datasetId === 'original335';
}

export function savesHistoryForDataset(datasetId: DatasetId): boolean {
  return datasetId === 'original335' || datasetId === 'browserImport';
}

export function assertKnownDataset(datasetId: DatasetId): void {
  if (datasetId !== 'original335' && datasetId !== 'browserImport') throw new Error('教材の種類が不明です。');
}

/** External API routes are never available to imported material. */
export function assertPublicDataset(datasetId: DatasetId): void {
  if (datasetId !== 'original335') {
    throw new Error('インポート教材を外部APIへ送信することはできません。');
  }
}

function invalidFile(): never {
  // Never include a filename, JSON parser error or any teaching text in errors.
  throw new Error('教材JSONの形式が正しくありません。通常教材は4〜1000件、体験セットは4問・各3択と正解・例文・歌唱読みを確認してください。');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readText(value: unknown, maxLength: number = importLimits.textCharacters): string {
  if (typeof value !== 'string' || value.length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) invalidFile();
  const text = value.trim();
  if (!text) invalidFile();
  return text;
}

function readTextItems(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > importLimits.textItems) invalidFile();
  return value.map((item) => {
    if (!isRecord(item)) invalidFile();
    return readText(item.text);
  });
}

function parseLegacyEntry(value: unknown, readings?: Record<string, unknown>): OnomatopoeiaEntry {
  if (!isRecord(value)) invalidFile();
  const answer = readText(value.onomatopoeia, importLimits.answerCharacters);
  const explanation = readText(readTextItems(value.meanings).join(' / '));
  const usages = readTextItems(value.usages);
  const displayText = usages.find((usage) => usage.includes(answer));
  if (!displayText) invalidFile();
  const rawReading = readings && Object.hasOwn(readings, answer) ? readings[answer] : undefined;
  const singingReading = rawReading === undefined ? undefined : readText(rawReading);
  return { word: answer, reading: answer, answer, explanation, displayText, questionText: displayText.replace(answer, '○○'), singingReading };
}

function parseEntry(value: unknown): OnomatopoeiaEntry {
  if (!isRecord(value)) invalidFile();
  const answer = readText(value.answer, importLimits.answerCharacters);
  const explanation = readText(value.explanation);
  const questionText = readText(value.questionText);
  if (!questionText.includes('○○')) invalidFile();
  const displayText = value.displayText === undefined
    ? readText(questionText.replaceAll('○○', answer))
    : readText(value.displayText);
  const reading = value.reading === undefined ? answer : readText(value.reading);
  const singingReading = value.singingReading === undefined ? undefined : readText(value.singingReading);
  // Copy only supported text fields. Imported URLs, markup, metadata and settings
  // never become DOM attributes, network destinations or storage records.
  return { word: answer, reading, answer, explanation, questionText, displayText, singingReading };
}

export type ImportedMaterial = {
  entries: OnomatopoeiaEntry[];
  experienceSet?: ExperienceSetInfo;
};

function readIdentifier(value: unknown): string {
  const identifier = readText(value, 80);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/u.test(identifier)) invalidFile();
  return identifier;
}

function parseExperienceSet(value: Record<string, unknown>): ImportedMaterial {
  if (value.format !== 'singlink-experience-set' || value.version !== 1
    || !Array.isArray(value.entries) || value.entries.length !== 4
    || value.records !== undefined) invalidFile();
  const experienceSet = { setId: readIdentifier(value.setId), title: readText(value.title, 120) };
  const entries = value.entries.map((raw) => {
    if (!isRecord(raw)) invalidFile();
    const entry = parseEntry(raw);
    // A fixed set needs an unambiguous blank and the matching complete lyric.
    const questionText = readText(raw.questionText);
    if (questionText.split('○○').length !== 2
      || readText(raw.displayText) !== questionText.replace('○○', entry.answer)) invalidFile();
    const singingReading = readText(raw.singingReading);
    const id = readIdentifier(raw.id);
    if (!Array.isArray(raw.choices) || raw.choices.length !== 3) invalidFile();
    const choices = raw.choices.map((choice) => readText(choice, importLimits.answerCharacters));
    if (new Set(choices).size !== 3 || choices.filter((choice) => choice === entry.answer).length !== 1) invalidFile();
    let choiceExplanations: Record<string, string> | undefined;
    if (raw.choiceExplanations !== undefined) {
      if (!isRecord(raw.choiceExplanations)
        || Object.keys(raw.choiceExplanations).length !== choices.length
        || choices.some((choice) => !Object.hasOwn(raw.choiceExplanations as object, choice))) invalidFile();
      const meanings = raw.choiceExplanations;
      choiceExplanations = Object.fromEntries(choices.map((choice) => [choice, readText(meanings[choice])]));
    }
    return { ...entry, id, choices, singingReading, ...(choiceExplanations ? { choiceExplanations } : {}) };
  });
  if (new Set(entries.map((entry) => entry.answer)).size !== 4
    || new Set(entries.map((entry) => entry.id)).size !== 4) invalidFile();
  return { entries, experienceSet };
}

function readJSON(text: string): Record<string, unknown> {
  if (new TextEncoder().encode(text).byteLength > importLimits.bytes) {
    throw new Error('教材ファイルは2 MiB以下にしてください。');
  }
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/u, '')) as unknown;
  } catch {
    invalidFile();
  }
  if (!isRecord(value)) invalidFile();
  return value;
}

export function parseImportedMaterial(text: string): ImportedMaterial {
  return parseSingleMaterial(readJSON(text));
}

function parseSingleMaterial(value: Record<string, unknown>): ImportedMaterial {
  // Only these root markers opt into the strict fixed-set contract. Other
  // format metadata belongs to legacy imports and remains ignored.
  const hasFixedSetMarker = Object.hasOwn(value, 'setId')
    || (typeof value.format === 'string' && value.format.trim().startsWith('singlink-experience-set'));
  if (hasFixedSetMarker) return parseExperienceSet(value);
  const legacy = Array.isArray(value.records);
  const rows = legacy ? value.records : value.entries;
  if (!Array.isArray(rows) || rows.length < importLimits.minEntries || rows.length > importLimits.maxEntries) invalidFile();
  if (value.readings !== undefined && !isRecord(value.readings)) invalidFile();
  const readings = isRecord(value.readings) ? value.readings : undefined;
  if (readings && Object.keys(readings).length > importLimits.maxEntries) invalidFile();
  const entries = rows.map((row) => legacy ? parseLegacyEntry(row, readings) : parseEntry(row));
  if (new Set(entries.map((entry) => entry.answer)).size !== entries.length) invalidFile();
  return { entries };
}

/** Kept for callers that only need the parsed entries. */
export function parseImportedDataset(text: string): OnomatopoeiaEntry[] {
  return parseImportedMaterial(text).entries;
}

type MaterialFile = Pick<File, 'name' | 'type' | 'size' | 'text'>;

async function readMaterialText(file: MaterialFile): Promise<string> {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > importLimits.bytes) {
    throw new Error('空でない2 MiB以下の教材JSONを選んでください。');
  }
  const acceptedTypes = ['', 'application/json', 'text/json', 'text/plain', 'application/octet-stream'];
  if (!/\.json$/iu.test(file.name) || !acceptedTypes.includes(file.type.toLowerCase())) {
    throw new Error('教材は .json ファイルで読み込んでください。');
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error('教材ファイルを読み込めませんでした。現在の教材は変更していません。');
  }
  return text;
}

/** Kept for existing import integrations. */
export async function readImportedDataset(file: Pick<File, 'name' | 'type' | 'size' | 'text'>): Promise<OnomatopoeiaEntry[]> {
  return (await readImportedMaterial(file)).entries;
}

export async function readImportedMaterial(file: MaterialFile): Promise<ImportedMaterial> {
  return parseImportedMaterial(await readMaterialText(file));
}

const bundleKey = 'singlink.experience-set-bundle.v1';
const bundleFormat = 'singlink-experience-set-bundle';

function parseBundle(value: Record<string, unknown>): ImportedMaterial[] {
  if (value.format !== bundleFormat || value.version !== 1 || !Array.isArray(value.sets) || !value.sets.length) invalidFile();
  const materials = value.sets.map(set => {
    if (!isRecord(set)) invalidFile();
    return parseExperienceSet(set);
  });
  if (new Set(materials.map(material => material.experienceSet!.setId)).size !== materials.length) invalidFile();
  return materials;
}

export async function readMaterialSelection(file: MaterialFile) {
  const text = await readMaterialText(file);
  const value = readJSON(text);
  return value.format === bundleFormat
    ? { materials: parseBundle(value), bundleText: text }
    : { materials: [parseSingleMaterial(value)], bundleText: undefined };
}

export function loadSavedBundle(): ImportedMaterial[] {
  try {
    const text = window.localStorage.getItem(bundleKey);
    return text ? parseBundle(readJSON(text)) : [];
  } catch {
    return [];
  }
}

export function saveBundle(text?: string) {
  try {
    if (text === undefined) window.localStorage.removeItem(bundleKey);
    else window.localStorage.setItem(bundleKey, text);
  } catch {
    throw new Error('ブラウザの教材保存領域を更新できませんでした。サイトの保存設定と空き容量を確認してください。');
  }
}

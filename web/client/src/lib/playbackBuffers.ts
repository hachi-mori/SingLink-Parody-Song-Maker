import type { DatasetId, SongDetail } from '@shared/types';
import { privateFetchOptions, privateSourceSong } from './localVoicevox';

export async function decodeVoice(context: BaseAudioContext, blob: Blob) {
  return context.decodeAudioData(await blob.arrayBuffer());
}

export async function decodeAccompaniment(
  context: BaseAudioContext,
  song: SongDetail,
  datasetId: DatasetId,
  errorMessage: (detail: string) => string,
  signal?: AbortSignal
) {
  const url = datasetId === 'browserImport' ? privateSourceSong(song).instUrl : song.instUrl;
  if (!url) return undefined;
  const response = await fetch(url, {
    ...(datasetId === 'browserImport' ? privateFetchOptions : {}),
    signal
  });
  if (!response.ok) throw new Error(errorMessage(response.statusText));
  return context.decodeAudioData(await response.arrayBuffer());
}

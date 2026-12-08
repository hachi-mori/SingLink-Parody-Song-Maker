import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { defaultMemorizationSourceSongId } from '@shared/memorizationSongs';
import type { DatasetId, SolvedTask, SongDetail, SongInfo } from '@shared/types';
import { fetchSongDetail, fetchSongs, checkVoicevox, type VoicevoxCheckResult } from './lib/api';
import { cloudVoicevoxUrl, isPublicSingLink, localVoicevoxUrl, usesDirectVoicevox } from './lib/localVoicevox';
import { createQuizAudioRound, type QuizAudioRound } from './lib/directVoicevox';
import { selectOnomatopoeiaQuestions } from './lib/quizSelection';
import { getStaticMemorizationSourceSongs } from './lib/staticSongs';
import { TitleScreen } from './screens/TitleScreen';
import { WriteLyricsScreen } from './screens/WriteLyricsScreen';
import { LoadingScreen } from './screens/LoadingScreen';
import { ResultScreen } from './screens/ResultScreen';
import { StaticImageScreen } from './screens/StaticImageScreen';
import { HowToScreen } from './screens/HowToScreen';
import { CreditsScreen } from './screens/CreditsScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { assetUrl } from './lib/assets';
import type { GeneratedResult } from './lib/generatedResult';
import { useLanguage, voicevoxFailureMessages } from './lib/i18n';
import { loadDemoBundle, type DemoBundle } from './lib/demo';
import { completeFixedDemo, getFixedDemoQuestions } from './lib/demoFlow';
import { browserImportDataset, original335Dataset, loadSavedBundle, readMaterialSelection, saveBundle, supportsEnglishForDataset } from './lib/quizDatasets';

type Screen = 'title' | 'write' | 'loading' | 'result' | 'howto' | 'credit' | 'history';


export function App() {
  const { language, setLanguage, t } = useLanguage();
  // Temporary public session: imported questions with one accompaniment.
  const importOnly = isPublicSingLink();
  const initialDatasetId = importOnly ? 'browserImport' : 'original335';
  const sourceSongs = getStaticMemorizationSourceSongs().filter(song =>
    !importOnly || song.id === defaultMemorizationSourceSongId);
  const demoRequested = !importOnly && new URLSearchParams(window.location.search).get('demo') === '1';
  const [screen, setScreen] = useState<Screen>('title');
  const [songs, setSongs] = useState<SongInfo[]>([]);
  const [materials, setMaterials] = useState(loadSavedBundle);
  const [bundleLoaded, setBundleLoaded] = useState(materials.length > 0);
  const [materialIndex, setMaterialIndex] = useState(0);
  const importedMaterial = materials[materialIndex];
  const importedEntries = importedMaterial?.entries;
  const [selectedDatasetId, setSelectedDatasetId] = useState<DatasetId>(initialDatasetId);
  const [activeDatasetId, setActiveDatasetId] = useState<DatasetId>(initialDatasetId);
  const [selectedSongId, setSelectedSongId] = useState('');
  const [selectedSourceSongId, setSelectedSourceSongId] = useState(defaultMemorizationSourceSongId);
  const [songDetail, setSongDetail] = useState<SongDetail>();
  const [voicevoxBaseUrl, setVoicevoxBaseUrl] = useState(() => isPublicSingLink() ? cloudVoicevoxUrl : localVoicevoxUrl);
  const [voicevoxStatus, setVoicevoxStatus] = useState<VoicevoxCheckResult>();
  const [checkingVoicevox, setCheckingVoicevox] = useState(false);
  const [loading, setLoading] = useState(false);
  const [titleError, setTitleError] = useState('');
  const [solvedTasks, setSolvedTasks] = useState<SolvedTask[]>([]);
  const [fullLyrics, setFullLyrics] = useState('');
  const [inputTexts, setInputTexts] = useState<string[]>([]);
  const [generatedResult, setGeneratedResult] = useState<GeneratedResult>();
  const [demoInfo, setDemoInfo] = useState<Pick<DemoBundle, 'disclosure' | 'credits'>>();
  const [demoBundle, setDemoBundle] = useState<DemoBundle>();
  const quizAudio = useRef<QuizAudioRound | undefined>(undefined);
  const releaseQuizAudio = () => {
    quizAudio.current?.cancel();
    quizAudio.current = undefined;
  };
  useEffect(() => releaseQuizAudio, []);
  const demoRequestedRef = useRef(false);
  const importGenerationRef = useRef(0);
  const connectionGenerationRef = useRef(0);
  const generationRetryRef = useRef<object | undefined>(undefined);
  useEffect(() => () => { generationRetryRef.current = undefined; }, []);
  const datasets = [
    ...(importOnly ? [] : [original335Dataset]),
    ...materials.map((material, index) => ({
      id: materials.length === 1 ? 'browserImport' : `import-${index}`,
      label: material.experienceSet?.title ?? browserImportDataset.label
    }))
  ];
  const selectedOption = selectedDatasetId === 'browserImport' && materials.length > 1
    ? `import-${materialIndex}` : selectedDatasetId;

  useLayoutEffect(() => {
    const main = document.querySelector<HTMLElement>('main');
    if (!main) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    main.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const target = main.querySelector<HTMLElement>('h1') ?? main;
    const previousTabIndex = target.getAttribute('tabindex');
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    return () => {
      if (previousTabIndex === null) target.removeAttribute('tabindex');
      else target.setAttribute('tabindex', previousTabIndex);
    };
  }, [screen]);

  const resetVoicevoxCheck = () => {
    connectionGenerationRef.current += 1;
    setCheckingVoicevox(false);
    setVoicevoxStatus(undefined);
  };

  const refreshVoicevox = useCallback(async (baseUrl: string, datasetId: DatasetId, mode?: 'automatic') => {
    const generation = ++connectionGenerationRef.current;
    setVoicevoxBaseUrl(baseUrl);
    setVoicevoxStatus(undefined);
    setCheckingVoicevox(true);
    try {
      const status = mode === 'automatic'
        ? await checkVoicevox(baseUrl, datasetId, mode)
        : await checkVoicevox(baseUrl, datasetId);
      if (generation === connectionGenerationRef.current) setVoicevoxStatus(status);
    } catch {
      if (generation === connectionGenerationRef.current) {
        setVoicevoxStatus({ ok: false, baseUrl, message: '', failure: 'networkError' });
      }
    } finally {
      if (generation === connectionGenerationRef.current) setCheckingVoicevox(false);
    }
  }, []);


  const cancelGenerationRetry = () => {
    generationRetryRef.current = undefined;
    setLoading(false);
  };

  const retrySong = async () => {
    if (generationRetryRef.current || !songDetail || generatedResult?.status !== 'skipped') return;
    const request = {};
    generationRetryRef.current = request;
    resetVoicevoxCheck();
    setLoading(true);
    try {
      const status = await checkVoicevox(voicevoxBaseUrl, activeDatasetId);
      if (generationRetryRef.current !== request) return;
      setVoicevoxStatus(status);
      if (!status.ok) {
        setGeneratedResult({
          status: 'skipped',
          message: voicevoxFailureMessages(status, activeDatasetId === 'browserImport', t).join(' ')
        });
        return;
      }
      quizAudio.current?.retry();
      setGeneratedResult(undefined);
      setScreen('loading');
    } catch {
      if (generationRetryRef.current === request) {
        setGeneratedResult({ status: 'skipped', message: t('refreshFailed') });
      }
    } finally {
      if (generationRetryRef.current === request) {
        generationRetryRef.current = undefined;
        setLoading(false);
      }
    }
  };

  const clearRound = () => {
    releaseQuizAudio();
    cancelGenerationRetry();
    setSongDetail(undefined);
    setSolvedTasks([]);
    setFullLyrics('');
    setInputTexts([]);
    if (generatedResult?.status === 'generated') URL.revokeObjectURL(generatedResult.blobUrl);
    setGeneratedResult(undefined);
    setDemoInfo(undefined);
    setDemoBundle(undefined);
    setActiveDatasetId(initialDatasetId);
  };

  const importDataset = async (file: File) => {
    const generation = ++importGenerationRef.current;
    setLoading(true);
    setTitleError('');
    try {
      const selection = await readMaterialSelection(file);
      if (generation !== importGenerationRef.current) return;
      if (selection.bundleText !== undefined || bundleLoaded) saveBundle(selection.bundleText);
      clearRound();
      setMaterials(selection.materials);
      setMaterialIndex(0);
      setBundleLoaded(selection.bundleText !== undefined);
      setSelectedDatasetId('browserImport');
      setSelectedSongId(songs.find((song) => song.mode === 'onomatopoeiaQuiz')?.id ?? '');
      setLanguage('ja');
      resetVoicevoxCheck();
    } catch (error) {
      if (generation === importGenerationRef.current) {
        setTitleError(error instanceof Error ? error.message : '教材を読み込めませんでした。現在の教材は変更していません。');
      }
    } finally {
      if (generation === importGenerationRef.current) setLoading(false);
    }
  };

  const clearImportedDataset = () => {
    if (bundleLoaded) {
      try { saveBundle(); }
      catch (error) {
        setTitleError((error as Error).message);
        return;
      }
    }
    importGenerationRef.current += 1;
    clearRound();
    resetVoicevoxCheck();
    setMaterials([]);
    setMaterialIndex(0);
    setBundleLoaded(false);
    setSelectedDatasetId(initialDatasetId);
    setTitleError('');
    setLoading(false);
    setScreen('title');
  };

  const startDemo = useCallback(async () => {
    setLoading(true);
    setTitleError('');
    try {
      const demo = await loadDemoBundle();
      setSongs([demo.song]);
      setSongDetail(demo.song);
      setActiveDatasetId('original335');
      setSolvedTasks([]);
      setFullLyrics('');
      setInputTexts([]);
      setGeneratedResult(undefined);
      setDemoInfo({ disclosure: demo.disclosure, credits: demo.credits });
      setDemoBundle(demo);
      setScreen('write');
    } catch (error) {
      setTitleError(language === 'en'
        ? t('demoLoadError')
        : error instanceof Error ? error.message : String(error));
      setScreen('title');
    } finally {
      setLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    if (demoRequested) return;
    const load = async () => {
      try {
        setSongs(await fetchSongs());
      } catch (error) {
        setTitleError(language === 'en' ? t('genericLoadError') : error instanceof Error ? error.message : String(error));
      }
    };
    void load();
  }, []);

  useEffect(() => {
    if (selectedDatasetId === 'browserImport' && language !== 'ja') {
      setLanguage('ja');
    }
  }, [selectedDatasetId, language, setLanguage]);

  useEffect(() => {
    if (selectedDatasetId === 'browserImport' && !selectedSongId) {
      setSelectedSongId(songs.find((song) => song.mode === 'onomatopoeiaQuiz')?.id ?? '');
    }
  }, [selectedDatasetId, selectedSongId, songs]);

  useEffect(() => {
    if (demoRequestedRef.current || !demoRequested) return;
    demoRequestedRef.current = true;
    void startDemo();
  }, [startDemo]);

  const startGame = async () => {
    if (importOnly && (selectedDatasetId !== 'browserImport' || !importedMaterial)) return;
    if (!selectedSongId) {
      setTitleError(t('selectSongError'));
      return;
    }

    setLoading(true);
    setTitleError('');
    try {
      const imported = selectedDatasetId === 'browserImport';
      const importedSong = songs.find((song) => song.id === selectedSongId && song.mode === 'onomatopoeiaQuiz');
      if (imported && (!importedSong || !importedEntries)) {
        throw new Error('教材を読み込み、オノマトペクイズを選んでください。');
      }
      if (usesDirectVoicevox(selectedDatasetId) && !checkingVoicevox && !voicevoxStatus?.ok) {
        void refreshVoicevox(voicevoxBaseUrl, selectedDatasetId);
      }
      // Imported rounds use existing metadata and local question data. Only
      // synthesis may later send text to the strictly validated loopback engine.
      const detail: SongDetail = imported
        ? { ...importedSong!, problems: [], onomatopoeiaEntries: importedEntries, experienceSet: importedMaterial?.experienceSet }
        : await fetchSongDetail(selectedSongId);
      let selectedDetail: SongDetail = detail;
      if (detail.mode === 'onomatopoeiaQuiz') {
        const sourceSong = sourceSongs.find((song) => song.id === selectedSourceSongId);
        if (!sourceSong) {
          throw new Error(t('sourceSongMissing'));
        }
        selectedDetail = {
          ...detail,
          sourceSong,
          instFileName: sourceSong.instFileName,
          instUrl: sourceSong.instUrl,
          baseScoreFileName: sourceSong.scoreFileName,
          baseScoreUrl: sourceSong.scoreUrl,
          trackName: sourceSong.title
        };
      }
      releaseQuizAudio();
      if (importOnly && selectedDetail.mode === 'onomatopoeiaQuiz') {
        quizAudio.current = createQuizAudioRound(selectedDetail, selectOnomatopoeiaQuestions(selectedDetail), selectedDatasetId, voicevoxBaseUrl);
      }
      setSongDetail(selectedDetail);
      setActiveDatasetId(selectedDatasetId);
      setSolvedTasks([]);
      setFullLyrics('');
      setInputTexts([]);
      setGeneratedResult(undefined);
      setDemoInfo(undefined);
      setDemoBundle(undefined);
      setScreen('write');
    } catch (error) {
      setTitleError(language === 'en' ? t('genericLoadError') : error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  if (screen === 'write' && songDetail) {
    return (
      <WriteLyricsScreen
        song={songDetail}
        datasetId={activeDatasetId}
        fixedOnomatopoeiaEntries={demoBundle ? getFixedDemoQuestions(demoBundle) : undefined}
        roundQuestions={quizAudio.current?.questions}
        onSettle={quizAudio.current?.settle}
        onCancel={() => { releaseQuizAudio(); setScreen('title'); }}
        onComplete={(tasks, lyrics, inputs) => {
          if (demoBundle) {
            const completion = completeFixedDemo(demoBundle, inputs);
            setSolvedTasks(completion.tasks);
            setFullLyrics(completion.fullLyrics);
            setInputTexts(completion.inputTexts);
            setGeneratedResult(completion.result);
            setScreen(completion.nextScreen);
            return;
          }
          setSolvedTasks(tasks);
          setFullLyrics(lyrics);
          setInputTexts(inputs);
          setScreen('loading');
        }}
      />
    );
  }

  if (screen === 'loading' && songDetail) {
    return (
      <LoadingScreen
        quizAudio={quizAudio.current}
        song={songDetail}
        datasetId={activeDatasetId}
        tasks={solvedTasks}
        fullLyrics={fullLyrics}
        inputTexts={inputTexts}
        voicevoxBaseUrl={voicevoxBaseUrl}
        voicevoxChecking={checkingVoicevox}
        voicevoxFailureMessage={voicevoxStatus?.ok === false
          ? voicevoxFailureMessages(voicevoxStatus, activeDatasetId === 'browserImport', t).join(' ')
          : undefined}
        voicevoxConnected={voicevoxStatus?.ok ?? (usesDirectVoicevox(activeDatasetId) ? undefined : true)}
        onBack={() => setScreen('write')}
        onDone={(result) => {
          if (result.status === 'generated') releaseQuizAudio();
          setGeneratedResult(result);
          setScreen('result');
        }}
      />
    );
  }

  if (screen === 'result' && songDetail && generatedResult) {
    return (
      <ResultScreen
        song={songDetail}
        datasetId={activeDatasetId}
        tasks={solvedTasks}
        fullLyrics={fullLyrics}
        result={generatedResult}
        demoDisclosure={demoInfo?.disclosure[language]}
        demoCredits={demoInfo?.credits}
        onHistory={() => setScreen('history')}
        onTitle={() => { releaseQuizAudio(); cancelGenerationRetry(); setScreen('title'); }}
        onRetry={retrySong}
        retrying={loading}
      />
    );
  }

  if (screen === 'howto') {
    return <HowToScreen importOnly={importOnly} onBack={() => setScreen('title')} />;
  }

  if (screen === 'credit') {
    if (language === 'en') {
      return <CreditsScreen onBack={() => setScreen('title')} />;
    }
    return <StaticImageScreen title={t('creditsTitle')} imageSrc={assetUrl('assets/texture/assets/credit.png')} onBack={() => setScreen('title')} />;
  }

  if (screen === 'history') {
    return <HistoryScreen onBack={() => setScreen('title')} />;
  }

  return (
    <TitleScreen
      importOnly={importOnly}
      songs={songs}
      datasets={datasets}
      selectedOption={selectedOption}
      bundleCount={bundleLoaded ? materials.length : undefined}
      selectedDatasetId={selectedDatasetId}
      importedEntryCount={importedEntries?.length}
      importedExperienceSet={importedMaterial?.experienceSet}
      onImportDataset={importDataset}
      onClearImportedDataset={clearImportedDataset}
      selectedSongId={selectedSongId}
      sourceSongs={sourceSongs}
      selectedSourceSongId={selectedSourceSongId}
      sourceSelectionEnabled={songs.find((song) => song.id === selectedSongId)?.mode === 'onomatopoeiaQuiz'}
      voicevoxBaseUrl={voicevoxBaseUrl}
      voicevoxStatus={voicevoxStatus}
      checkingVoicevox={checkingVoicevox}
      checksVoicevoxOnStart={usesDirectVoicevox(selectedDatasetId) && !checkingVoicevox && !voicevoxStatus?.ok}
      loading={loading}
      error={titleError}
      onSelectSong={setSelectedSongId}
      onSelectDataset={(option) => {
        const datasetId = option === 'original335' ? 'original335' : 'browserImport';
        if (option.startsWith('import-')) setMaterialIndex(Number(option.slice(7)));
        clearRound();
        resetVoicevoxCheck();
        setSelectedDatasetId(datasetId);
        if (!supportsEnglishForDataset(datasetId)) setLanguage('ja');
      }}
      onSelectSourceSong={setSelectedSourceSongId}
      onBaseUrlChange={(baseUrl) => {
        resetVoicevoxCheck();
        setVoicevoxBaseUrl(baseUrl);
      }}
      onCheckVoicevox={(baseUrl) => { void refreshVoicevox(baseUrl, selectedDatasetId); }}
      onStart={startGame}
      onOpenHowTo={() => setScreen('howto')}
      onOpenCredit={() => setScreen('credit')}
      onOpenHistory={() => setScreen('history')}
    />
  );
}

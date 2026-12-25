'use strict';

(() => {
  const view = document.querySelector('#view');
  const stageBox = document.querySelector('#stage');
  const cast = document.querySelector('#cast');
  const demo = document.querySelector('#demo');
  const cameraButton = document.querySelector('#camera');
  const cameraText = document.querySelector('#cameratext');
  const sound = document.querySelector('#sound');
  const soundText = document.querySelector('#soundtext');
  const preview = document.querySelector('#preview');
  const previewStatus = document.querySelector('#previewstatus');
  const video = document.querySelector('#video');
  const fullscreen = document.querySelector('#fullscreen');
  const outsideStage = document.querySelectorAll('.top, .intro, .controls, footer');
  const status = document.querySelector('#status');
  const hint = document.querySelector('#hint');
  const reaction = document.querySelector('#reaction');
  const stageError = document.querySelector('#stageerror');

  const instructions = 'カメラに手を見せてください。';
  const cheerHint = '手を映している間は、歓声が続きます。';
  const demoDuration = 3400;
  const messages = {
    off: ['off', 'カメラはオフ', instructions],
    permission: ['loading', 'カメラの許可を待っています', 'ブラウザーでカメラの使用を許可してください。'],
    loading: ['loading', '手の認識を準備中', instructions],
    ready: ['ready', '手の認識を待っています', instructions],
    denied: ['error', 'カメラの使用が許可されていません', 'ブラウザーの設定で許可してから、もう一度起動してください。'],
    missing: ['error', 'カメラが見つかりません', 'カメラを接続してから、もう一度起動してください。'],
    disconnected: ['error', 'カメラに接続できません', 'カメラを使用中のアプリを閉じて、もう一度起動してください。'],
    trackingError: ['error', '手の認識を開始できませんでした', 'カメラをもう一度起動してください。'],
    unavailable: ['error', 'このページではカメラを使えません', 'localhost または HTTPS のブラウザーで開いてください。'],
    cheer: ['cheer', '歓声が上がっています！', cheerHint]
  };

  let stage;
  let cameraMode = 'off';
  let showing = 'off';
  let count = 0;
  let cheering = false;
  let demoTimer;
  let enabled = true;
  let audioContext;
  let audioLoading;
  let voice;

  function display(next) {
    if (showing === next) return;
    showing = next;
    const [mode, label, help] = messages[next];
    status.dataset.mode = mode;
    status.lastElementChild.textContent = label;
    hint.textContent = help;
  }

  function updateCamera(next) {
    if (cameraMode === next) return;
    cameraMode = next;
    stage?.setCameraActive(camera.active);
    cameraButton.setAttribute('aria-pressed', String(camera.active));
    cameraText.textContent = camera.active ? 'カメラを停止' : 'カメラを起動';
    preview.toggleAttribute('data-live', Boolean(video.srcObject));
    previewStatus.textContent = messages[next === 'hand' ? 'ready' : next][1];
    updateReaction();
  }

  function audioUnavailable(error) {
    console.warn('Cheer audio unavailable.', error);
    enabled = false;
    sound.disabled = true;
    sound.setAttribute('aria-pressed', 'false');
    soundText.textContent = '音声を読み込めません';
  }

  function updateSoundButton() {
    if (sound.disabled) return;
    const audible = enabled && audioContext?.state === 'running';
    sound.setAttribute('aria-pressed', String(audible));
    soundText.textContent = audible ? '音声オン' : enabled ? '音声を有効にする' : '音声オフ';
  }

  function prepareAudio() {
    if (sound.disabled || audioContext) return;
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    } catch (error) {
      audioUnavailable(error);
      return;
    }
    audioContext.addEventListener('statechange', () => {
      updateSoundButton();
      if (audioContext.state === 'running') startAudio();
    });
    audioLoading = fetch('Audio/CheerLoop.wav')
      .then((file) => {
        if (!file.ok) throw new Error('Audio HTTP ' + file.status);
        return file.arrayBuffer();
      })
      .then((bytes) => audioContext.decodeAudioData(bytes))
      .catch((error) => {
        audioUnavailable(error);
        return null;
      });
    updateSoundButton();
  }

  function unlockAudio() {
    if (!enabled || sound.disabled) return;
    prepareAudio();
    audioContext?.resume().then(startAudio, updateSoundButton);
  }

  function stopAudio() {
    if (!voice) return;
    const { source, gain } = voice;
    voice = undefined;
    const now = audioContext.currentTime;
    gain.gain.setTargetAtTime(0, now, .025);
    source.stop(now + .15);
  }

  async function startAudio() {
    const buffer = await audioLoading;
    if (!cheering || !enabled || voice || !buffer || audioContext.state !== 'running') return;
    const source = audioContext.createBufferSource();
    const gain = audioContext.createGain();
    gain.gain.value = 0;
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain).connect(audioContext.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    gain.gain.setTargetAtTime(1, audioContext.currentTime, .025);
    source.start();
    voice = { source, gain };
  }

  function updateReaction() {
    const active = count > 0 && !document.hidden && (cameraMode === 'hand' || demoTimer !== undefined);
    const idleMode = cameraMode === 'hand' ? 'ready' : cameraMode;
    display(active ? 'cheer' : idleMode);
    if (cheering === active) return;
    cheering = active;
    stage.setCheering(active);
    reaction.toggleAttribute('data-active', active);
    if (active) startAudio();
    else stopAudio();
  }

  const camera = WaveVision.camera(video, updateCamera);

  demo.addEventListener('click', () => {
    unlockAudio();
    clearTimeout(demoTimer);
    demoTimer = setTimeout(() => {
      demoTimer = undefined;
      updateReaction();
    }, demoDuration);
    updateReaction();
  });
  cameraButton.addEventListener('click', () => {
    if (camera.active) camera.stop();
    else {
      unlockAudio();
      camera.start();
    }
  });
  sound.addEventListener('click', () => {
    if (enabled && audioContext?.state === 'running') {
      enabled = false;
      stopAudio();
    } else {
      enabled = true;
      unlockAudio();
    }
    updateSoundButton();
  });

  function updateFullscreenButton() {
    const expanded = document.fullscreenElement === stageBox || stageBox.hasAttribute('data-expanded');
    const label = expanded ? '全画面表示を終了' : '全画面表示';
    fullscreen.setAttribute('aria-label', label);
    fullscreen.title = label;
  }

  function setExpanded(expanded) {
    stageBox.toggleAttribute('data-expanded', expanded);
    outsideStage.forEach((element) => { element.inert = expanded; });
    updateFullscreenButton();
    fullscreen.focus({ preventScroll: true });
  }

  fullscreen.addEventListener('click', async () => {
    if (stageBox.hasAttribute('data-expanded')) {
      setExpanded(false);
      return;
    }
    if (document.fullscreenElement === stageBox) {
      await document.exitFullscreen();
      return;
    }
    unlockAudio();
    if (document.fullscreenEnabled && stageBox.requestFullscreen) {
      try {
        await stageBox.requestFullscreen();
        return;
      } catch (error) {
        console.warn('Using the expanded view instead of browser fullscreen.', error);
      }
    }
    setExpanded(true);
  });
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && stageBox.hasAttribute('data-expanded')) setExpanded(false);
  });

  window.addEventListener('pagehide', () => {
    clearTimeout(demoTimer);
    demoTimer = undefined;
    camera.stop();
    updateReaction();
  });
  document.addEventListener('visibilitychange', updateReaction);

  function showError(message) {
    stageError.textContent = message;
    stageError.hidden = false;
    if (!count) {
      camera.stop();
      cast.lastElementChild.textContent = 'ルームを開けません';
      cameraButton.disabled = true;
    }
  }

  if (location.protocol === 'file:') {
    showError('同じフォルダーの Start.command を開くと、ブラウザーでルームが起動します。');
    return;
  }
  try {
    stage = createWaveStage(view, (loaded) => {
      count = loaded;
      cast.lastElementChild.textContent = loaded === 4 ? 'アバター 4人' : '読み込み中 ' + loaded + ' / 4';
      if (loaded === 4) cast.dataset.ready = '';
    });
    stage.ready.then((results) => {
      const errors = results.filter((result) => result.status === 'rejected');
      if (errors.length) {
        errors.forEach((result) => console.warn('Could not load avatar.', result.reason));
        if (count) cast.lastElementChild.textContent = 'アバター ' + count + '人';
        showError(count ? '一部のアバターを読み込めませんでした。' : 'アバターを読み込めませんでした。ページを再読み込みしてください。');
      }
      demo.disabled = !count;
      if (count) updateReaction();
    });
    prepareAudio();
    camera.start();
  } catch (error) {
    console.error(error);
    showError('3Dの表示に対応したブラウザーで開いてください。');
  }
})();

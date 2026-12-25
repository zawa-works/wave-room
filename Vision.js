'use strict';

window.WaveVision = (() => {
  const interval = 1000 / 24;
  const handLossDelay = 650;
  const cameraStallDelay = 3500;

  function workerDetector() {
    const worker = new Worker('HandVision/Worker.js');
    let pending;
    let closed = false;
    function settle(error, result) {
      const request = pending;
      pending = undefined;
      if (!request) return;
      if (error) request.reject(error);
      else request.resolve(result);
    }
    worker.onmessage = ({ data }) => settle(data.error ? new Error(data.error) : null, data.result);
    worker.onerror = () => settle(new Error('Hand tracking worker failed'));
    function send(message, transfer = []) {
      return new Promise((resolve, reject) => {
        pending = { resolve, reject };
        try {
          worker.postMessage(message, transfer);
        } catch (error) {
          settle(error);
        }
      });
    }
    return {
      ready: send({}),
      async detectForVideo(video, now) {
        const frame = await createImageBitmap(video);
        try {
          if (closed) throw new Error('Hand tracking stopped');
          return await send({ frame, now }, [frame]);
        } finally {
          frame.close();
        }
      },
      close() {
        closed = true;
        worker.terminate();
        settle(new Error('Hand tracking stopped'));
      }
    };
  }

  async function prepare(session, useWorker) {
    if (useWorker) {
      try {
        const detector = workerDetector();
        session.detector = detector;
        await detector.ready;
        session.usingWorker = true;
        return;
      } catch {
        session.detector?.close();
        session.detector = undefined;
        if (!session.active) return;
      }
    }
    const detector = await window.createHandDetector();
    if (session.active) session.detector = detector;
    else detector.close();
  }

  function camera(video, notify) {
    let current;
    const canUseWorker = typeof Worker === 'function' && typeof OffscreenCanvas === 'function' &&
      typeof createImageBitmap === 'function';

    function stop() {
      const session = current;
      if (!session) return;
      current = undefined;
      session.active = false;
      session.stopFrames?.();
      session.detector?.close();
      session.stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      notify('off');
    }

    function monitor(session) {
      let lastCheck = -Infinity;
      let lastTime = -1;
      let token;
      let busy = false;
      let lastResultAt;
      let missingSince;
      let handTimer;
      const supportsVideoFrames = typeof video.requestVideoFrameCallback === 'function';

      function schedule() {
        if (token !== undefined || busy || !session.active || document.hidden) return;
        token = supportsVideoFrames ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame);
      }

      function cancel() {
        if (token === undefined) return;
        if (supportsVideoFrames) video.cancelVideoFrameCallback(token);
        else cancelAnimationFrame(token);
        token = undefined;
      }

      function forgetHand() {
        if (handTimer === undefined) return;
        clearTimeout(handTimer);
        handTimer = undefined;
        missingSince = undefined;
        if (session.active) notify('ready');
      }

      function checkCamera() {
        const remaining = cameraStallDelay - (performance.now() - lastResultAt);
        if (remaining > 0) handTimer = setTimeout(checkCamera, Math.ceil(remaining));
        else forgetHand();
      }

      async function frame(now) {
        token = undefined;
        if (!session.active || document.hidden) return;
        if (video.readyState < 2 || video.currentTime === lastTime || now - lastCheck < interval) {
          schedule();
          return;
        }
        lastTime = video.currentTime;
        lastCheck = now;
        busy = true;
        try {
          let result;
          try {
            result = await session.detector.detectForVideo(video, now);
          } catch (error) {
            if (!session.active || !session.usingWorker) throw error;
            session.detector.close();
            session.detector = undefined;
            session.usingWorker = false;
            await prepare(session, false);
            return;
          }
          if (!session.active || document.hidden) return;
          lastResultAt = performance.now();
          if (result.landmarks.length) {
            missingSince = undefined;
            if (handTimer === undefined) {
              handTimer = setTimeout(checkCamera, cameraStallDelay);
              notify('hand');
            }
          } else if (handTimer !== undefined) {
            // A slow frame is not evidence that the hand left the image.
            missingSince ??= lastResultAt;
            if (lastResultAt - missingSince >= handLossDelay) forgetHand();
          }
        } catch (error) {
          if (!session.active) return;
          console.warn('Hand tracking stopped.', error);
          stop();
          notify('trackingError');
        } finally {
          busy = false;
          schedule();
        }
      }

      function onVisibility() {
        if (document.hidden) {
          cancel();
          forgetHand();
        } else schedule();
      }

      document.addEventListener('visibilitychange', onVisibility);
      session.stopFrames = () => {
        cancel();
        forgetHand();
        document.removeEventListener('visibilitychange', onVisibility);
      };
      schedule();
    }

    async function start() {
      if (current) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        notify('unavailable');
        return;
      }
      const session = { active: true };
      current = session;
      notify('permission');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24, max: 30 }
          }
        });
        if (!session.active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        session.stream = stream;
        stream.getVideoTracks().forEach((track) => track.addEventListener('ended', () => {
          if (!session.active) return;
          stop();
          notify('disconnected');
        }));
        video.srcObject = stream;
        notify('loading');
        await video.play();
        if (!session.active) return;
        await prepare(session, canUseWorker);
        if (!session.active) return;
        notify('ready');
        monitor(session);
      } catch (error) {
        if (!session.active) return;
        const hadStream = Boolean(session.stream);
        stop();
        if (error.name === 'NotAllowedError' || error.name === 'SecurityError') notify('denied');
        else if (error.name === 'NotFoundError') notify('missing');
        else if (hadStream) {
          console.warn('Hand tracking setup failed.', error);
          notify('trackingError');
        } else notify('disconnected');
      }
    }
    return { start, stop, get active() { return Boolean(current); } };
  }

  return { camera };
})();

'use strict';

importScripts('Tracker.js');

let detector;
self.onmessage = async ({ data: { frame, now } }) => {
  try {
    if (!frame) {
      detector = await self.createHandDetector();
      self.postMessage({});
      return;
    }
    const { landmarks } = detector.detectForVideo(frame, now);
    self.postMessage({ result: { landmarks } });
  } catch (error) {
    self.postMessage({ error: error.message });
  } finally {
    frame?.close();
  }
};

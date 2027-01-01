import { createApp } from './app.js';

const { app, config, repo, realtime } = createApp();

app.listen(config.port, () => {
  console.info(
    JSON.stringify({
      level: 'info',
      msg: 'fair_enough_api_started',
      port: config.port,
      env: config.nodeEnv,
      storage: repo.mode,
      realtime: realtime.mode,
      geminiConfigured: Boolean(config.geminiApiKey),
      customMlConfigured: Boolean(config.mlModelPath || config.mlInferenceUrl),
    })
  );
});

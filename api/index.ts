import { createApp } from '../apps/api/src/app.js';

// Reuse Express instance & warm ONNX session across serverless invocations
const { app } = createApp();

export default app;

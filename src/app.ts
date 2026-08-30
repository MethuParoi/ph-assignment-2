import express from 'express';

import { sendError, sendSuccess } from './utils/response.js';

export const app = express();

app.use(express.json());

app.get('/health', (_req, res) => {
  return sendSuccess(res, 200, 'Service is healthy', { status: 'ok' });
});

app.use((_req, res) => {
  return sendError(res, 404, 'Route not found');
});

import { realtimeHandler, realtimeKey } from '../server/realtime.mjs';

export default function handler(req, res) {
  return realtimeHandler(req, res, realtimeKey(process.env));
}

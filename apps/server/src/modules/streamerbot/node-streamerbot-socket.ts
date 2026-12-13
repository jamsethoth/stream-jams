import WebSocket from "ws";
import type { StreamerBotSocket } from "./streamerbot-client.js";

// Streamer.bot 1.0.7's GetEvents (45 sources, 139 Twitch types) is the largest known frame at 10,120 bytes; 1 MiB is ~100x headroom.
export const streamerBotMaxPayloadBytes = 1024 * 1024;

export function createNodeStreamerBotSocket(url: string): StreamerBotSocket {
  return new WebSocket(url, { maxPayload: streamerBotMaxPayloadBytes });
}

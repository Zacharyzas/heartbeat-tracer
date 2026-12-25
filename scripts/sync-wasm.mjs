// Copies the MediaPipe runtime out of node_modules so the app serves it itself.
// Nothing is loaded from a CDN, which is what lets the page block all outside connections.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url));
const to = fileURLToPath(new URL('../public/mediapipe', import.meta.url));
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });

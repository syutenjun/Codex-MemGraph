import fs from 'node:fs';
import path from 'node:path';

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function safeReadJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export class InboxStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.hookStatusPath = path.join(dataDir, 'hook-status.json');
    fs.mkdirSync(dataDir, { recursive: true });
  }

  loadHookStatus() {
    return safeReadJson(this.hookStatusPath, {
      lastSessionStartAt: null,
      lastUserPromptSubmitAt: null,
      totalInjections: 0,
      lastEvent: null,
    });
  }

  recordHookEvent(patch) {
    try {
      const curr = this.loadHookStatus();
      atomicWriteJson(this.hookStatusPath, { ...curr, ...patch });
    } catch {
      // Telemetry is best-effort
    }
  }
}

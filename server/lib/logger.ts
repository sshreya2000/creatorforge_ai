import os from 'os';

export type LogSeverity = 'INFO' | 'WARNING' | 'ERROR';

export function logRenderEvent(
  severity: LogSeverity,
  event: string,
  fields: Record<string, unknown>
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    severity,
    event,
    revision: process.env.K_REVISION || 'local',
    instance: process.env.HOSTNAME || os.hostname(),
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (severity === 'ERROR') {
    console.error(line);
  } else if (severity === 'WARNING') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

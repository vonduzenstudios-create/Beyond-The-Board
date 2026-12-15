import type { ProviderUsage } from './provider';

/**
 * Responses recorded before the GM command built from them is submitted (ADR 0017 section 6).
 * After a crash the orchestrator submits from the record instead of calling the provider again
 * (scenario S21). Local mode keeps them in memory; the server stores them durably.
 */
export interface RecordedResponse {
  readonly requestKey: string;
  readonly output: unknown;
  readonly usage: ProviderUsage;
}

export interface ResponseStore {
  get(requestKey: string): RecordedResponse | undefined;
  put(response: RecordedResponse): void;
}

export function memoryResponseStore(): ResponseStore {
  const responses = new Map<string, RecordedResponse>();
  return {
    get: (key) => responses.get(key),
    put: (response) => {
      responses.set(response.requestKey, response);
    },
  };
}

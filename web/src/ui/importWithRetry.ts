import { noteImportFailure } from "./newVersion";

const RETRY_DELAY_MS = 600;

export async function importWithRetry<T>(load: () => Promise<T>, retries = 1, delayMs = RETRY_DELAY_MS): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await load();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  noteImportFailure(lastError);
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

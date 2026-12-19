export interface Keyring {
  set(candidate: string): boolean;
  has(): boolean;
  forget(): void;
  use<T>(action: (key: string) => T): T;
  scrub(text: string): string;
}

const KEY_SHAPE = /^[A-Za-z0-9_\-]{20,400}$/;

export function createKeyring(): Keyring {
  let secret: string | null = null;
  return {
    set(candidate: string): boolean {
      const trimmed = candidate.trim();
      if (!KEY_SHAPE.test(trimmed)) return false;
      secret = trimmed;
      return true;
    },
    has(): boolean {
      return secret !== null;
    },
    forget(): void {
      secret = null;
    },
    use<T>(action: (key: string) => T): T {
      if (secret === null) throw new Error("No API key is set. Type one in, then ask again.");
      return action(secret);
    },
    scrub(text: string): string {
      return secret === null || secret.length === 0 ? text : text.split(secret).join("[key]");
    },
  };
}

export const historianKeyring = createKeyring();

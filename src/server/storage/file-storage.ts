/** Private document storage. Keys are random and chosen by us, never taken from user input. */
export interface FileStorage {
  put(key: string, bytes: Buffer, mimeType: string): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

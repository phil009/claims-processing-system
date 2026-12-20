/** Private document storage. Keys are random and chosen by us, never taken from user input. */
export interface FileStorage {
  put(key: string, bytes: Buffer, mimeType: string): Promise<void>;
  /** A link that works for a short time only, for someone already allowed to see the file. */
  signedUrl(key: string, expiresInSeconds: number): Promise<string>;
  remove(keys: string[]): Promise<void>;
}

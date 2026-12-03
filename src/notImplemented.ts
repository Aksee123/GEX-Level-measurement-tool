/** Placeholder used by foundation stubs. Each session removes its own uses. */
export function notImplemented(owner: string, fn: string): never {
  throw new Error(`NOT_IMPLEMENTED: ${fn} (owner ${owner})`);
}

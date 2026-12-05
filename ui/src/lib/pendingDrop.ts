// A file dropped on the sign-in screen waits here for the account gate: it must
// not open into a workspace that the gate is about to replace with the
// account's own recovery copy.

let pending: File | null = null;

export function holdDroppedFile(file: File): void {
  pending = file;
}

export function takeDroppedFile(): File | null {
  const file = pending;
  pending = null;
  return file;
}

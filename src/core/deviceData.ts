/** Account data and drafts must not survive sign-out on a shared device. */
export function clearDeviceData(storage: Pick<Storage, 'length' | 'key' | 'removeItem'>, preserveSessionHint = false): void {
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith('mabda') && !(preserveSessionHint && key === 'mabda.wasIn')) storage.removeItem(key);
  }
}

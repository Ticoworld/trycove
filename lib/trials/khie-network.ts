export async function waitForKhieAdvertisedAddress(
  readAddresses: () => readonly unknown[],
  timeoutMs: number,
) {
  const deadline = Date.now() + timeoutMs;
  while (readAddresses().length === 0 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (readAddresses().length === 0) throw new Error('Khie relay reservation produced no advertised address.');
}

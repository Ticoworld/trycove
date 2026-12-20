/**
 * Runs a read against a table that an older database may not have yet, and gives undefined when it is missing.
 * Asking first would cost a second trip to the database on every page. Any other failure is still thrown.
 */
export async function whenTableExists<T>(read: () => PromiseLike<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    const {code, cause} = error as {code?: string; cause?: {code?: string}};
    if (code === '42P01' || cause?.code === '42P01') return undefined;
    throw error;
  }
}

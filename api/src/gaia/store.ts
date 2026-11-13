// Byte access to tile files: R2 in the Worker, or anything else in tests.
import type { AsyncBuffer } from 'hyparquet'

export interface BlobStore {
  getText(key: string): Promise<string | null>
  getRange(key: string, offset: number, length: number): Promise<ArrayBuffer>
}

/** Request and byte counts, so each query can report what it cost. */
export interface IoStats {
  requests: number
  bytes: number
}

export function r2Store(bucket: R2Bucket): BlobStore {
  return {
    async getText(key) {
      const object = await bucket.get(key)
      return object ? object.text() : null
    },
    async getRange(key, offset, length) {
      const object = await bucket.get(key, { range: { offset, length } })
      if (!object) throw new Error(`R2 object not found: ${key}`)
      return object.arrayBuffer()
    },
  }
}

/** An AsyncBuffer over one stored file that counts every read. */
export function fileBuffer(store: BlobStore, key: string, byteLength: number, io: IoStats): AsyncBuffer {
  return {
    byteLength,
    async slice(start: number, end = byteLength) {
      const data = await store.getRange(key, start, end - start)
      io.requests += 1
      io.bytes += data.byteLength
      return data
    },
  }
}

/**
 * An AsyncBuffer that serves one byte range from memory (fetched once) and falls back
 * to `file` for anything outside it. Reading a row group through this costs a single
 * request instead of one per column chunk.
 */
export async function prefetchedBuffer(file: AsyncBuffer, start: number, end: number): Promise<AsyncBuffer> {
  const data = await file.slice(start, end)
  return {
    byteLength: file.byteLength,
    slice(from: number, to = file.byteLength) {
      if (from >= start && to <= end) return data.slice(from - start, to - start)
      return file.slice(from, to)
    },
  }
}

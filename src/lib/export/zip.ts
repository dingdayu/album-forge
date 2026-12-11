/**
 * Minimal ZIP writer for photo exports.
 *
 * JPEGs are already compressed, so entries are stored (method 0) instead of
 * deflated. The output is a conventional ZIP 2.0 archive with UTF-8 names and
 * no Zip64 extension; exports are capped well below the 4 GiB / 65 535 entry
 * limits.
 */

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const VERSION_NEEDED = 20;
const UTF8_FLAG = 0x0800;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = ((CRC_TABLE[(crc ^ (bytes[index] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  /** Path inside the archive. Forward slashes only. */
  name: string;
  data: Uint8Array;
}

export interface ZipOptions {
  /** Modification time recorded for every entry. Defaults to now. */
  modifiedAt?: Date;
  /** Optional archive comment (UTF-8). */
  comment?: string;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, date: day };
}

function assertEntryCount(count: number): void {
  if (count > 0xffff) {
    throw new Error('ZIP archive has too many entries for Zip32');
  }
}

/**
 * Build an uncompressed ZIP archive in memory.
 *
 * The file order is preserved so a photo export lists pages in album order.
 */
export function createZip(entries: readonly ZipEntry[], options: ZipOptions = {}): Uint8Array {
  assertEntryCount(entries.length);
  const encoder = new TextEncoder();
  const { time, date } = dosDateTime(options.modifiedAt ?? new Date());
  const encoded = entries.map((entry) => ({
    name: encoder.encode(entry.name),
    data: entry.data,
    crc: crc32(entry.data),
  }));

  const localSize = encoded.reduce(
    (total, entry) => total + 30 + entry.name.length + entry.data.length,
    0,
  );
  const centralSize = encoded.reduce((total, entry) => total + 46 + entry.name.length, 0);
  const comment = options.comment ? encoder.encode(options.comment) : null;
  const endSize = 22 + (comment?.length ?? 0);
  const totalSize = localSize + centralSize + endSize;
  if (totalSize > 0xffffffff) {
    throw new Error('ZIP archive exceeds the 4 GiB Zip32 limit');
  }

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);
  const offsets: number[] = [];
  let offset = 0;

  for (const entry of encoded) {
    offsets.push(offset);
    view.setUint32(offset, LOCAL_HEADER_SIGNATURE, true);
    view.setUint16(offset + 4, VERSION_NEEDED, true);
    view.setUint16(offset + 6, UTF8_FLAG, true);
    view.setUint16(offset + 8, 0, true); // stored
    view.setUint16(offset + 10, time, true);
    view.setUint16(offset + 12, date, true);
    view.setUint32(offset + 14, entry.crc, true);
    view.setUint32(offset + 18, entry.data.length, true);
    view.setUint32(offset + 22, entry.data.length, true);
    view.setUint16(offset + 26, entry.name.length, true);
    view.setUint16(offset + 28, 0, true); // extra length
    offset += 30;
    output.set(entry.name, offset);
    offset += entry.name.length;
    output.set(entry.data, offset);
    offset += entry.data.length;
  }

  const centralOffset = offset;
  encoded.forEach((entry, index) => {
    view.setUint32(offset, CENTRAL_HEADER_SIGNATURE, true);
    view.setUint16(offset + 4, VERSION_NEEDED, true); // version made by
    view.setUint16(offset + 6, VERSION_NEEDED, true);
    view.setUint16(offset + 8, UTF8_FLAG, true);
    view.setUint16(offset + 10, 0, true); // stored
    view.setUint16(offset + 12, time, true);
    view.setUint16(offset + 14, date, true);
    view.setUint32(offset + 16, entry.crc, true);
    view.setUint32(offset + 20, entry.data.length, true);
    view.setUint32(offset + 24, entry.data.length, true);
    view.setUint16(offset + 28, entry.name.length, true);
    view.setUint16(offset + 30, 0, true); // extra
    view.setUint16(offset + 32, 0, true); // comment
    view.setUint16(offset + 34, 0, true); // disk number
    view.setUint16(offset + 36, 0, true); // internal attributes
    view.setUint32(offset + 38, 0, true); // external attributes
    view.setUint32(offset + 42, offsets[index] ?? 0, true);
    offset += 46;
    output.set(entry.name, offset);
    offset += entry.name.length;
  });

  view.setUint32(offset, END_OF_CENTRAL_DIRECTORY_SIGNATURE, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, encoded.length, true);
  view.setUint16(offset + 10, encoded.length, true);
  view.setUint32(offset + 12, offset - centralOffset, true);
  view.setUint32(offset + 16, centralOffset, true);
  view.setUint16(offset + 20, comment?.length ?? 0, true);
  offset += 22;
  if (comment) {
    output.set(comment, offset);
  }

  return output;
}

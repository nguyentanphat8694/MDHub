import zlib from 'node:zlib';

function parseZip64Extra(
  buf: Buffer,
  extraStart: number,
  extraLen: number,
  needsUncomp: boolean,
  needsComp: boolean,
  needsOffset: boolean,
): { compSize?: number; lho?: number } {
  let pos = extraStart;
  const end = extraStart + extraLen;
  while (pos + 4 <= end) {
    const headerId = buf.readUInt16LE(pos);
    const dataSize = buf.readUInt16LE(pos + 2);
    pos += 4;
    if (headerId === 0x0001) {
      let cursor = pos;
      if (needsUncomp && cursor + 8 <= pos + dataSize) {
        cursor += 8;
      }
      let compSize: number | undefined;
      if (needsComp && cursor + 8 <= pos + dataSize) {
        compSize = Number(buf.readBigUInt64LE(cursor));
        cursor += 8;
      }
      let lho: number | undefined;
      if (needsOffset && cursor + 8 <= pos + dataSize) {
        lho = Number(buf.readBigUInt64LE(cursor));
      }
      return { compSize, lho };
    }
    pos += dataSize;
  }
  return {};
}

/**
 * Minimal zero-dependency ZIP central-directory reader for .figcraft archives.
 * Supports STORED (method 0), DEFLATE (method 8), and ZIP64 extra fields.
 */
export function extractZipEntry(zipBuffer: Buffer, targetName: string): Buffer | null {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cdOffset + 46 > zipBuffer.length) break;
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;

    const method = zipBuffer.readUInt16LE(cdOffset + 10);
    let compressedSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cdOffset + 24);
    const fileNameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    let localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);

    const fileName = zipBuffer.toString(
      'utf8',
      cdOffset + 46,
      cdOffset + 46 + fileNameLen,
    );

    if (fileName === targetName) {
      if (
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff ||
        localHeaderOffset === 0xffffffff
      ) {
        const z64 = parseZip64Extra(
          zipBuffer,
          cdOffset + 46 + fileNameLen,
          extraLen,
          uncompressedSize === 0xffffffff,
          compressedSize === 0xffffffff,
          localHeaderOffset === 0xffffffff,
        );
        if (z64.compSize !== undefined) compressedSize = z64.compSize;
        if (z64.lho !== undefined) localHeaderOffset = z64.lho;
      }

      if (localHeaderOffset + 30 > zipBuffer.length) return null;
      if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;
      const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > zipBuffer.length) return null;

      const compressed = zipBuffer.subarray(dataStart, dataEnd);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) return zlib.inflateRawSync(compressed);
      return null;
    }

    cdOffset += 46 + fileNameLen + extraLen + commentLen;
  }

  return null;
}

// 아주 작은 ZIP 읽기·쓰기 (브라우저·서버 공용). 새 패키지 없이 Word(.docx)·Excel(.xlsx)을 읽고 Word 파일을 만든다.
// - 읽기: 중앙 디렉터리를 보고 파일을 꺼낸다. 압축(deflate)은 표준 DecompressionStream("deflate-raw")로 푼다.
// - 쓰기: 압축하지 않고(stored) 묶는다. Word는 이 형식도 정상으로 연다.

const text_decoder = new TextDecoder();
const text_encoder = new TextEncoder();

async function inflate_raw(data: Uint8Array, max_bytes: number) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  let expanded = 0;
  const bounded = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      expanded += chunk.byteLength;
      if (expanded > max_bytes) throw new Error("압축을 푼 파일이 너무 큽니다.");
      controller.enqueue(chunk);
    },
  }));
  return new Uint8Array(await new Response(bounded).arrayBuffer());
}

/** ZIP 안의 파일 이름 → 꺼내는 함수. ZIP이 아니면 null */
export function read_zip(bytes: Uint8Array, max_entry_bytes = Number.POSITIVE_INFINITY, max_total_bytes = max_entry_bytes * 4): Map<string, () => Promise<Uint8Array>> | null {
  // 꺼낸 파일 크기 합 상한 (파일 하나마다 상한 안이어도 시트 수백 개로 메모리가 바닥나지 않게, 2026-12-11 무작위 시험)
  let total = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const entries = new Map<string, () => Promise<Uint8Array>>();
  for (let n = 0; n < count; n += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) return null;
    const method = view.getUint16(offset + 10, true);
    const compressed_size = view.getUint32(offset + 20, true);
    const expanded_size = view.getUint32(offset + 24, true);
    const name_length = view.getUint16(offset + 28, true);
    const extra_length = view.getUint16(offset + 30, true);
    const comment_length = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = text_decoder.decode(bytes.subarray(offset + 46, offset + 46 + name_length));
    entries.set(name, async () => {
      const room = Math.min(max_entry_bytes, max_total_bytes - total);
      if (expanded_size > room || (method === 0 && compressed_size > room)) {
        throw new Error("압축을 푼 파일이 너무 큽니다.");
      }
      const local_name = view.getUint16(local + 26, true);
      const local_extra = view.getUint16(local + 28, true);
      const start = local + 30 + local_name + local_extra;
      const data = bytes.subarray(start, start + compressed_size);
      let out: Uint8Array;
      if (method === 0) out = data;
      else if (method === 8) out = await inflate_raw(data, room);
      else throw new Error("지원하지 않는 압축 방식입니다.");
      total += out.byteLength;
      return out;
    });
    offset += 46 + name_length + extra_length + comment_length;
  }
  return entries;
}

export async function read_zip_text(entries: Map<string, () => Promise<Uint8Array>>, name: string) {
  const entry = entries.get(name);
  return entry ? text_decoder.decode(await entry()) : null;
}

const crc_table = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) crc = crc_table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 파일 이름 → 글자 내용(text) 또는 이진 내용(data, 예: Word 안의 서명 칸 이미지)을 압축 없이 ZIP으로 묶는다 */
export function write_zip(files: ({ name: string; text: string } | { name: string; data: Uint8Array })[]) {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = text_encoder.encode(file.name);
    const data = "data" in file ? file.data : text_encoder.encode(file.text);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 이름
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const central_size = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, central_size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[]);
}

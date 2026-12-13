// Read one stored Responses event per poll. An image can occupy a single very
// large SSE data line. Keep only its metadata in memory as we pass the image on.
const decoderWindow = 16384;
const metadataLimit = 131072;
const imageTextLimit = 22000000;
const previewLimit = 8 * 1024 * 1024;

export async function* sseData(reader) {
  const decoder = new TextDecoder();
  let prefix = '', mode = 'header', lineStarted = false, frameData = false, swallowLf = false;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return;
    for (let offset = 0; offset < value.length; offset += decoderWindow) {
      const text = decoder.decode(value.subarray(offset, offset + decoderWindow), {stream:true});
      let start = 0;
      while (start < text.length) {
        if (swallowLf) {
          swallowLf = false;
          if (text[start] === '\n' && ++start === text.length) break;
        }
        const match = /[\r\n]/.exec(text.slice(start));
        const end = match ? start + match.index : text.length;
        let fragment = text.slice(start, end);
        if (fragment) lineStarted = true;
        if (mode === 'header') {
          const take = Math.min(5 - prefix.length, fragment.length);
          prefix += fragment.slice(0, take);
          fragment = fragment.slice(take);
          if (prefix.length === 5) {
            mode = prefix === 'data:' ? 'space' : 'ignored';
            if (mode === 'space') {
              if (frameData) yield '\n';
              frameData = true;
            }
          }
        }
        if (mode === 'space' && fragment) {
          if (fragment[0] === ' ') fragment = fragment.slice(1);
          mode = 'data';
        }
        if (mode === 'data' && fragment) yield fragment;
        if (!match) break;
        if (!lineStarted && frameData) {
          frameData = false;
          yield null; // end of frame
        }
        prefix = '';
        mode = 'header';
        lineStarted = false;
        swallowLf = text[end] === '\r';
        start = end + 1;
      }
    }
  }
}

// The provider's image fields are base64 JSON strings. The footer can contain
// sequence_number, so consume through the closing quote before advancing it.
export async function* imageValue(parts, cursor) {
  let size = 0;
  for (;;) {
    const end = cursor.text.indexOf('"');
    const value = end < 0 ? cursor.text : cursor.text.slice(0, end);
    size += value.length;
    if (size > imageTextLimit) throw new Error('Слишком большой кадр генерации.');
    cursor.text = end < 0 ? '' : cursor.text.slice(end + 1);
    if (end >= 0) cursor.ended = true;
    if (value) yield value;
    if (cursor.ended) return;
    const next = await parts.next();
    if (next.done || next.value === null) throw new Error('Получен неполный кадр генерации.');
    cursor.text = next.value;
  }
}

// Previews can be encoded differently from the requested final WebP. Determine
// MIME from the bytes and give R2 a Blob with a known length. Bound the bytes
// kept per preview; a large or unsupported preview must not block the final.
export async function mapImageBlob(parts, maxBytes = previewLimit) {
  const chunks = [], head = new Uint8Array(12);
  let page = new Uint8Array(65536), used = 0;
  let size = 0, rest = '', skipped = false, padding = false;
  for await (const fragment of parts) {
    if (skipped) continue;
    rest += fragment.replace(/\\/g, '');
    const end = rest.length - rest.length % 4;
    if (!end) continue;
    let decoded;
    try {
      if (padding) throw new Error('Unexpected base64 after padding');
      const encoded = rest.slice(0, end);
      padding = encoded.endsWith('=');
      decoded = atob(encoded);
    } catch { skipped = true; chunks.length = 0; continue; }
    rest = rest.slice(end);
    if (size + decoded.length > maxBytes) {
      skipped = true; chunks.length = 0; continue;
    }
    for (let i = 0; i < decoded.length; i++) {
      const byte = decoded.charCodeAt(i);
      if (size < head.length) head[size] = byte;
      page[used++] = byte;
      size++;
      if (used === page.length) {
        chunks.push(page);
        page = new Uint8Array(65536);
        used = 0;
      }
    }
  }
  if (skipped || rest.length || size < head.length) return false;
  const header = new DataView(head.buffer);
  let contentType;
  if (header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57454250 && header.getUint32(4,true) + 8 === size) contentType = 'image/webp';
  if (header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a) contentType = 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) contentType = 'image/jpeg';
  if (!contentType) return false;
  if (used) chunks.push(page.subarray(0,used));
  return new Blob(chunks, {type:contentType});
}

export async function storeMapArtPreview(parts, bucket, path) {
  const blob = await mapImageBlob(parts);
  return Boolean(blob && await bucket.put(path, blob, {httpMetadata:{contentType:blob.type}}));
}

function progress(event, hasPreview) {
  const sequence = Number.isSafeInteger(event.sequence_number) && event.sequence_number >= 0
    ? event.sequence_number : null;
  const type = event.type;
  const times = {};
  for (const [field, key] of [['created_at', 'providerCreatedAt'], ['completed_at', 'providerCompletedAt']]) {
    const ms = event.response?.[field] * 1000;
    if (Number.isSafeInteger(ms) && ms > 0) times[key] = ms;
  }
  if (type === 'response.created') {
    if (typeof event.response?.id !== 'string' || !event.response.id) throw new Error('Сервис не передал номер генерации.');
    const queued = event.response.status === 'queued';
    return {kind:'created', responseId:event.response.id, stage:queued ? 'queued' : 'rendering', providerState:queued ? 'queued' : 'processing', sequence, ...times};
  }
  if (type === 'response.completed' || type === 'response.image_generation_call.completed' ||
      (type === 'response.output_item.done' && event.item?.type === 'image_generation_call' && event.item.status === 'completed')) {
    return {kind:'completed', providerState:'completed', sequence, ...times};
  }
  if (['response.failed','response.incomplete','response.cancelled','error'].includes(type)) {
    const code = event.response?.error?.code ?? event.response?.incomplete_details?.reason ?? event.code;
    return {kind:'failed', code:typeof code === 'string' ? code : 'generation_failed', sequence};
  }
  if (sequence === null) return null;
  if (type === 'response.image_generation_call.partial_image' && hasPreview) return {kind:'preview', providerState:'drawing', sequence};
  if (['response.image_generation_call.partial_image','response.image_generation_call.generating'].includes(type)) {
    return {kind:'progress', stage:'rendering', providerState:'drawing', sequence};
  }
  if (type === 'response.queued') return {kind:'progress',stage:'queued',providerState:'queued',sequence};
  if (['response.in_progress','response.image_generation_call.in_progress'].includes(type)) {
    return {kind:'progress',stage:'rendering',providerState:'processing',sequence};
  }
  // Text/reasoning output and keepalives can arrive before the image tool
  // starts. Consume them on this same stream, without claiming it is drawing.
  return null;
}

export async function readMapArtEvent(response, {savePreview, onImageStart, afterSequence = -1} = {}) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Пустой ответ генератора.');
  const parts = sseData(reader);
  let metadata = '', pending = '', hasPreview = false;
  try {
    for (;;) {
      const next = await parts.next();
      if (next.done) throw new Error('Поток событий генерации прервался.');
      if (next.value === null) {
        const json = (metadata + pending).trim();
        if (json && json !== '[DONE]') {
          const status = progress(JSON.parse(json), hasPreview);
          if (status && (status.sequence === null || status.sequence > afterSequence)) return status;
        }
        metadata = ''; pending = ''; hasPreview = false;
        continue;
      }
      pending += next.value;
      for (;;) {
        const field = /"(partial_image_b64|result)"\s*:\s*"/.exec(pending);
        if (!field) {
          // Leave enough text to recognize a field name split across reads.
          const flush = Math.max(0, pending.length - 96);
          metadata += pending.slice(0, flush);
          pending = pending.slice(flush);
          break;
        }
        const end = field.index + field[0].length;
        metadata += pending.slice(0, end) + '"';
        const cursor = {text:pending.slice(end), ended:false};
        const value = imageValue(parts, cursor);
        onImageStart?.(field[1]);
        if (field[1] === 'partial_image_b64' && savePreview) {
          hasPreview = await savePreview(value);
          if (!cursor.ended) throw new Error('Предпросмотр не был сохранён полностью.');
        } else {
          // A finished response or output_item.done may repeat the whole final
          // image. The result is downloaded separately from the stored job.
          for await (const _ of value) { /* discard */ }
        }
        pending = cursor.text;
      }
      if (metadata.length > metadataLimit) throw new Error('Слишком много метаданных генерации.');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    await parts.return();
  }
}

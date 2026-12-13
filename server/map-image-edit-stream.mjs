import { imageValue, mapImageBlob, sseData } from './map-art-events.mjs';

const imageLimit = 15_000_000;
const metadataLimit = 128 * 1024;
const chunkSize = 16 * 1024;

async function* jsonFragments(reader) {
  const decoder = new TextDecoder();
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    for (let i=0; i<value.length; i+=chunkSize) {
      yield decoder.decode(value.subarray(i, i+chunkSize), {stream:true});
    }
  }
  yield decoder.decode();
  yield null;
}

// On the Images API both previews and finals use b64_json. Its type may follow
// the image in JSON object order. Only decoded binary pages and small event
// metadata are retained until the complete event identifies the frame.
async function* frames(parts) {
  let metadata = '', pending = '', blob;
  for (;;) {
    const next = await parts.next();
    if (next.done) break;
    if (next.value === null) {
      const json = (metadata + pending).trim();
      if (json === '[DONE]') break;
      if (json) yield {event:JSON.parse(json),blob};
      metadata = ''; pending = ''; blob = undefined;
      continue;
    }
    pending += next.value;
    const field = /"b64_json"\s*:\s*"/.exec(pending);
    if (field) {
      if (blob !== undefined) throw new Error('В событии генератора несколько изображений.');
      const end = field.index + field[0].length;
      metadata += pending.slice(0,end) + '"';
      const cursor = {text:pending.slice(end), ended:false};
      blob = await mapImageBlob(imageValue(parts,cursor), imageLimit);
      pending = cursor.text;
    }
    // Preserve the tail for a field name spanning two transport chunks.
    const flush = Math.max(0, pending.length - 96);
    metadata += pending.slice(0,flush);
    pending = pending.slice(flush);
    if (metadata.length > metadataLimit) throw new Error('Слишком много метаданных генерации.');
  }
}

export async function consumeImageEdit(response,{onPreview,onFinal}) {
  const media = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (media !== 'text/event-stream' && media !== 'application/json') {
    await response.body?.cancel();
    throw new Error('Сервис генерации вернул неизвестный формат ответа.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Сервис генерации не передал результат.');
  const isJson = media === 'application/json';
  const parts = isJson ? jsonFragments(reader) : sseData(reader);
  try {
    for await (const {event,blob} of frames(parts)) {
      if (event.type === 'error' || event.error) {
        const code = event.error?.code ?? event.code;
        throw Object.assign(new Error('Генератор вернул ошибку обработки.'), {
          providerCode:typeof code === 'string' && /^[a-z0-9_]{1,80}$/i.test(code) ? code : 'generation_failed',
        });
      }
      if (event.type === 'image_edit.partial_image') {
        if (blob && event.b64_json === '') await onPreview?.(blob,event);
        continue;
      }
      if (event.type === 'image_edit.completed' || isJson && event.data?.length === 1) {
        const envelope = isJson ? event.data[0] : event;
        if (blob?.type !== 'image/webp' || envelope.b64_json !== '') {
          throw new Error('Генератор вернул повреждённое изображение.');
        }
        return await onFinal(blob,event);
      }
    }
    throw new Error('Сервис завершил передачу без готового изображения.');
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
    await parts.return();
  }
}

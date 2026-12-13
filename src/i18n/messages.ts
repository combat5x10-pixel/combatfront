import { t, isCatalogMessage, isCatalogParagraph, catalogMessageWeight } from './index'

/** Deterministic receipts sometimes concatenate complete catalog sentences.
 * This fallback is restricted to explicitly generated bodies, never free-form
 * player messages, model replies or quoted history. */
export function translateGeneratedText(source: string, translate: (text: string) => string = t, sentenceFirst=false): string {
  if(isCatalogMessage(source))return translate(source)
  const phrase = (part: string): string => {
    if(isCatalogMessage(part))return translate(part)
    const punctuation = part.match(/^([\s\S]*?)([.!?])$/u)
    if(punctuation&&catalogMessageWeight(punctuation[1])>catalogMessageWeight(part)){
      const body=translate(punctuation[1])
      if(body!==punctuation[1])return body+punctuation[2]
    }
    const sentence = translate(part)
    if (sentence !== part) return sentence
    return punctuation ? translate(punctuation[1]) + punctuation[2] : part
  }
  // Split canonical prose before matching templates: a broad placeholder in
  // the first sentence must not consume the rest of a report paragraph.
  const sentences=source.split(/((?<=[.!?])\s+(?=[\p{Lu}]))/u)
  const complete=sentenceFirst&&!isCatalogParagraph(source)?sentences.map(phrase).join(''):translate(source)
  // Report sentences have complete templates, including their parameters.
  // Never run translated Ukrainian back through Russian fragment patterns.
  if(sentenceFirst)return complete
  // A rendered placeholder may contain several sentences or skill names.
  // Translate remaining complete phrases after a translated heading too;
  // values such as “Practice topics: сохранение артиллерии” start lowercase.
  return complete.split(/((?<=[.!?])\s+(?=[\p{Lu}])|(?<=:)\s+(?=[\p{L}]))/u).map(part => {
    const translated = phrase(part)
    return translated.split(/(,\s+)/u).map(phrase).join('')
  }).join('')
}

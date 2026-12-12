export function searchKey(text: string) {
  return text.trim().normalize('NFC').toLocaleLowerCase('de')
    .replaceAll('ß', 'ss').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue')
}

export function searchMatcher(query: string) {
  if (!query.trim()) return () => true
  const words = searchKey(query).split(/\s+/)
  return (...fields: (string | null | undefined)[]) => {
    const text = searchKey(fields.join(' '))
    return words.every(word => text.includes(word))
  }
}

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]) {
  return searchMatcher(query)(...fields)
}

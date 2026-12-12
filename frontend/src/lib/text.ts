/** "in testing" → "In testing": a label from the rules shown as the first word of a sentence. */
export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

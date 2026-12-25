/** Chapter titles that are not part of the story. PURE: shared by main and the renderer. */

const NON_STORY_RE =
  /^\s*(cover|title[\s-]?page|table\s+of\s+contents?|toc|contents?|copyright(\s+page)?|dedication|about\s+(the\s+)?(author|book|story)?|preface|foreword|acknowledgements?|acknowledgments?|index|glossary|bibliography|colophon|epigraph|half[\s-]?title|imprint|legal(\s+notice)?|disclaimer|author'?s?\s+(note|word)|front\s+matter|back\s+matter)\s*$/i;

export function isNonStoryTitle(label: string): boolean {
  return NON_STORY_RE.test(label);
}

import { CLEANUP_REGEX, INVALID_CITATION_REGEX } from '@librechat/chat';

export {
  SPAN_REGEX,
  CLEANUP_REGEX,
  COMPOSITE_REGEX,
  STANDALONE_PATTERN,
  INVALID_CITATION_REGEX,
} from '@librechat/chat';

/** Text without the citation anchors only the chat can turn into sources. */
export const stripCitations = (text: string): string =>
  text.replace(INVALID_CITATION_REGEX, '').replace(CLEANUP_REGEX, '');

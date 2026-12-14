import type { FileTypeGroup } from 'librechat-data-provider';
import type { FileOriginView } from '~/hooks/Files/useFileLibrary';
import type { TranslationKeys } from '~/hooks';

export const originLabelKeys: Record<FileOriginView, TranslationKeys> = {
  all: 'com_files_origin_all',
  uploaded: 'com_files_origin_uploaded',
  generated: 'com_files_origin_generated',
};

export const typeLabelKeys: Record<FileTypeGroup, TranslationKeys> = {
  image: 'com_files_type_image',
  document: 'com_files_type_document',
  spreadsheet: 'com_files_type_spreadsheet',
  presentation: 'com_files_type_presentation',
};

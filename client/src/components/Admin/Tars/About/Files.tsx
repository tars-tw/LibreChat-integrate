import { Download } from 'lucide-react';
import { resolveAppUrl } from 'librechat-data-provider';
import { SBOM_FILES } from './helpers';
import { useLocalize } from '~/hooks';

/** Downloadable files attached to the release: the SBOM for each shipped image. */
export default function Files() {
  const localize = useLocalize();

  return (
    <div className="flex flex-col gap-3">
      <ul className="space-y-2.5">
        {SBOM_FILES.map((file) => (
          <li key={file.key} className="flex flex-col gap-0.5">
            <a
              href={resolveAppUrl(`/sbom/${file.filename}`)}
              download={file.filename}
              className="text-link-inline flex w-fit items-center gap-2 text-sm hover:underline dark:text-blue-400"
            >
              <Download className="size-3.5 shrink-0" aria-hidden />
              {file.filename}
            </a>
            <span className="text-text-secondary ms-[1.375rem] text-xs">
              {localize(file.labelKey)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-text-secondary text-xs">{localize('com_ui_tars_about_sbom_format')}</p>
    </div>
  );
}

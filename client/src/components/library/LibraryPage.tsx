import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { LayoutGrid } from 'lucide-react';

export function LibraryPage(): React.JSX.Element {
  const { t } = useTranslation(['common']);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center rounded-lg border border-line bg-surface-1 p-8 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-surface-2 text-fg-2">
        <LayoutGrid className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <h2 className="text-[15px] font-semibold text-fg-1">{t('common:pages.library')}</h2>
    </div>
  );
}

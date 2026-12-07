import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createBrowserExportAdapter, type ExportAdapter } from '../../export';

const ExportContext = createContext<ExportAdapter | null>(null);

export interface ExportProviderProps {
  readonly adapter?: ExportAdapter;
  readonly children: ReactNode;
}

export function ExportProvider({ adapter, children }: ExportProviderProps) {
  const activeAdapter = useMemo(() => adapter ?? createBrowserExportAdapter(), [adapter]);
  return <ExportContext.Provider value={activeAdapter}>{children}</ExportContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useExportAdapter(): ExportAdapter {
  const ctx = useContext(ExportContext);
  if (!ctx) {
    return createBrowserExportAdapter();
  }
  return ctx;
}

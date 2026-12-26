import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const SetPageNameContext = createContext<(name: string | undefined) => void>(() => undefined);

export interface DocumentTitleProviderProps {
  section?: string;
  children: ReactNode;
}

export function DocumentTitleProvider({ section, children }: DocumentTitleProviderProps) {
  const [pageName, setPageName] = useState<string>();
  const page = [pageName, section].filter(Boolean).join(' - ');
  const title = page ? `${page} | SudoSOS` : 'SudoSOS';

  useEffect(() => {
    document.title = title;
  }, [title]);

  return <SetPageNameContext value={setPageName}>{children}</SetPageNameContext>;
}

export interface DocumentTitleProps {
  name: string | undefined;
}

export function DocumentTitle({ name }: DocumentTitleProps) {
  const setPageName = useContext(SetPageNameContext);

  useEffect(() => {
    setPageName(name);
    return () => setPageName(undefined);
  }, [name, setPageName]);

  return null;
}

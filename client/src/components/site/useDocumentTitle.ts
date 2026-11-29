import { useEffect } from 'react';

/** Sets the tab title as "<title> · Digital Heroes". */
export function useDocumentTitle(title?: string) {
  useEffect(() => {
    if (!title) return;
    const prev = document.title;
    document.title = `${title} · Digital Heroes`;
    return () => {
      document.title = prev;
    };
  }, [title]);
}

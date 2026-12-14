import { useState } from 'react';

/** Copy text to the clipboard; `copied` is true for two seconds after. */
export function useCopied() {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return { copied, copy };
}

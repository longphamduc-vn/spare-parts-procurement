import { useEffect, useRef, useState } from 'react';

const COPIED_MS = 2000;

/** Copy text to the clipboard; `copied` is true for two seconds after, `failed` when the browser refused. */
export function useCopied() {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        setFailed(false);
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
      },
      () => setFailed(true),
    );
  };
  return { copied, failed, copy };
}

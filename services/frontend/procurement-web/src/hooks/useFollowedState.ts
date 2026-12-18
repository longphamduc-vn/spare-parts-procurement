import { useState, type Dispatch, type SetStateAction } from 'react';

/**
 * Screen state that starts from a working-context value (the header's process or team) and goes
 * back to it whenever that value changes: the user may still pick another one on the screen.
 * Reset during render, not in an effect, so the screen never shows a frame with the old value.
 */
export function useFollowedState<T>(source: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(source);
  const [followed, setFollowed] = useState<T>(source);
  if (!Object.is(followed, source)) {
    setFollowed(source);
    setValue(source);
  }
  return [value, setValue];
}

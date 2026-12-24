import { useEffect, useMemo, useRef } from 'react';

async function playFromStart(audio: HTMLAudioElement): Promise<void> {
  try {
    audio.currentTime = 0;
    await audio.play();
  } catch {
    return;
  }
}

export function useSound(url: string): { play: () => void } {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const audio = new Audio(url);
    audio.preload = 'auto';
    audioRef.current = audio;
    return () => {
      audioRef.current = null;
    };
  }, [url]);

  return useMemo(
    () => ({
      play: () => {
        if (audioRef.current) void playFromStart(audioRef.current);
      },
    }),
    [],
  );
}

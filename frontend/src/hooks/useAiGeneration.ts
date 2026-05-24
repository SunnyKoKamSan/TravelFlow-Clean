import { useCallback, useState } from 'react';

export function useAiGeneration() {
  const [isGenerating, setIsGenerating] = useState(false);

  const startGenerating = useCallback(() => {
    setIsGenerating(true);
  }, []);

  const stopGenerating = useCallback(() => {
    setIsGenerating(false);
  }, []);

  return {
    isGenerating,
    startGenerating,
    stopGenerating,
  };
}

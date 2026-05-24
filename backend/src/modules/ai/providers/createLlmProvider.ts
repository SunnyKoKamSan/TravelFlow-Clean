import config from '../../../config/index.js';
import { GeminiProvider } from './GeminiProvider.js';
import { GroqProvider } from './GroqProvider.js';
import { HuggingFaceProvider } from './HuggingFaceProvider.js';
import { LlmProvider } from './LlmProvider.js';

export function createLlmProvider(): LlmProvider {
  switch (config.AI_PROVIDER) {
    case 'gemini':
      return new GeminiProvider();
    case 'groq':
      return new GroqProvider();
    case 'huggingface':
    default:
      return new HuggingFaceProvider();
  }
}

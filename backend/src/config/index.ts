import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  API_URL: z.string().url().default('http://localhost:5000'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  FIREBASE_PROJECT_ID: z.string().default(''),
  AI_PROVIDER: z.enum(['huggingface', 'gemini', 'groq']).default('huggingface'),
  HF_API_KEY: z.string().optional(),
  HF_SPACE_URL: z.string().url().default('https://m-ric-ai-travel-planner.hf.space'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('llama-3.3-70b-versatile'),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('Invalid backend environment configuration:', parsedEnv.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsedEnv.data;

if (env.AI_PROVIDER === 'gemini' && !env.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is required when AI_PROVIDER=gemini');
  process.exit(1);
}

if (env.AI_PROVIDER === 'groq' && !env.GROQ_API_KEY) {
  console.error('GROQ_API_KEY is required when AI_PROVIDER=groq');
  process.exit(1);
}

export const config = {
  ...env,
  GEOCODING_TIMEOUT: 3000,
  WEATHER_TIMEOUT: 2000,
};

export default config;

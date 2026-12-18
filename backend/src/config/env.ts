import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  DYNAMODB_MODE: z.enum(['LOCAL', 'AWS']).default('LOCAL'),
  DYNAMODB_ENDPOINT: z.string().url().default('http://localhost:8000'),
  DYNAMODB_TABLE_PREFIX: z.string().default('blanketrun_dev_'),
  AWS_REGION: z.string().default('ap-south-1'),
  AWS_ACCESS_KEY_ID: z.string().optional(), AWS_SECRET_ACCESS_KEY: z.string().optional(), AWS_SESSION_TOKEN: z.string().optional(),
  SES_REGION: z.string().default('ap-south-1'), SES_FROM_EMAIL: z.string().email().default('no-reply@example.test'),
  EMAIL_MODE: z.enum(['console', 'ses']).default('console'),
  JWT_ACCESS_SECRET: z.string().min(32).default('development-access-secret-change-me-000000'),
  JWT_REFRESH_SECRET: z.string().min(32).default('development-refresh-secret-change-me-000000'),
  ACCESS_TOKEN_EXPIRY: z.string().default('15m'), REFRESH_TOKEN_EXPIRY: z.string().default('30d'),
  RESERVATION_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(5000), LOG_LEVEL: z.string().default('info')
});
export const env = envSchema.parse(process.env);

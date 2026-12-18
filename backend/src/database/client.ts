import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { env } from '../config/env.js';
export const rawDdb = new DynamoDBClient({
  region: env.AWS_REGION,
  ...(env.DYNAMODB_MODE === 'LOCAL' ? { endpoint: env.DYNAMODB_ENDPOINT, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } } : {})
});
export const ddb = DynamoDBDocumentClient.from(rawDdb, { marshallOptions: { removeUndefinedValues: true } });
export const table = (suffix: string) => `${env.DYNAMODB_TABLE_PREFIX}${suffix}`;

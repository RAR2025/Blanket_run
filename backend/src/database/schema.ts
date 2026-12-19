import { CreateTableCommand, DescribeTableCommand, DescribeTimeToLiveCommand, UpdateTimeToLiveCommand, waitUntilTableExists } from '@aws-sdk/client-dynamodb';
import { rawDdb, table } from './client.js';
const name = table('main');
async function ensureTtl(): Promise<void> {
  try {
    const ttl = await rawDdb.send(new DescribeTimeToLiveCommand({ TableName: name }));
    const status = ttl.TimeToLiveDescription?.TimeToLiveStatus;
    if (status === 'ENABLED' || status === 'ENABLING') return;
    await rawDdb.send(new UpdateTimeToLiveCommand({ TableName: name, TimeToLiveSpecification: { Enabled: true, AttributeName: 'ttl' } }));
  } catch {
    // Ignore if local/test backend does not support TTL management
  }
}
export async function ensureTable(): Promise<void> {
  try {
    await rawDdb.send(new DescribeTableCommand({ TableName: name }));
    await ensureTtl();
    return;
  } catch (e) { if ((e as {name?:string}).name !== 'ResourceNotFoundException') throw e; }
  await rawDdb.send(new CreateTableCommand({ TableName: name, BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [
      {AttributeName:'pk',AttributeType:'S'},{AttributeName:'sk',AttributeType:'S'},
      {AttributeName:'g1pk',AttributeType:'S'},{AttributeName:'g1sk',AttributeType:'S'},
      {AttributeName:'g2pk',AttributeType:'S'},{AttributeName:'g2sk',AttributeType:'S'}
    ], KeySchema:[{AttributeName:'pk',KeyType:'HASH'},{AttributeName:'sk',KeyType:'RANGE'}],
    GlobalSecondaryIndexes:[
      {IndexName:'gsi1',KeySchema:[{AttributeName:'g1pk',KeyType:'HASH'},{AttributeName:'g1sk',KeyType:'RANGE'}],Projection:{ProjectionType:'ALL'}},
      {IndexName:'gsi2',KeySchema:[{AttributeName:'g2pk',KeyType:'HASH'},{AttributeName:'g2sk',KeyType:'RANGE'}],Projection:{ProjectionType:'ALL'}}
    ]
  }));
  await waitUntilTableExists({client:rawDdb, maxWaitTime:60}, {TableName:name});
  await ensureTtl();
}

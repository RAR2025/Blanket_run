import { DeleteCommand, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, table } from './client.js';
import type { RecordItem } from '../shared/types.js';
export const mainTable = table('main');
export const get = async <T=RecordItem>(pk:string, sk:string) => (await ddb.send(new GetCommand({TableName:mainTable,Key:{pk,sk},ConsistentRead:true}))).Item as T|undefined;
export const put = async (item:RecordItem, condition?:string, names?:Record<string,string>, values?:Record<string,unknown>) => ddb.send(new PutCommand({TableName:mainTable,Item:item, ...(condition?{ConditionExpression:condition}:{}),...(names?{ExpressionAttributeNames:names}:{}),...(values?{ExpressionAttributeValues:values}:{})}));
export const update = async (input:ConstructorParameters<typeof UpdateCommand>[0]) => { const {TableName:_ignored,...rest}=input; return ddb.send(new UpdateCommand({TableName:mainTable,...rest})); };
export const del = async (pk:string,sk:string) => ddb.send(new DeleteCommand({TableName:mainTable,Key:{pk,sk}}));
export const query = async (input:Omit<ConstructorParameters<typeof QueryCommand>[0],'TableName'>) => ddb.send(new QueryCommand({TableName:mainTable,...input}));
export const scan = async (input:Omit<ConstructorParameters<typeof ScanCommand>[0],'TableName'>={}) => ddb.send(new ScanCommand({TableName:mainTable,...input}));
export const transact = async (TransactItems:NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']>) => ddb.send(new TransactWriteCommand({TransactItems}));
export const now = () => new Date().toISOString();
export const id = () => crypto.randomUUID();
export function record(entity:string,pk:string,sk:string,attrs:Record<string,unknown>={}):RecordItem {
  const at=now(); return {pk,sk,entity,createdAt:at,updatedAt:at,...attrs} as RecordItem;
}

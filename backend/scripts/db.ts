import { DeleteTableCommand, DescribeTableCommand } from '@aws-sdk/client-dynamodb';
import { rawDdb,table } from '../src/database/client.js';
import { ensureTable } from '../src/database/schema.js';
import { env } from '../src/config/env.js';
const action=process.argv[2], name=table('main');
if(action==='init'){await ensureTable();console.log(`Ready: ${name}`);}
else if(action==='status'){try{const x=await rawDdb.send(new DescribeTableCommand({TableName:name}));console.log(JSON.stringify({name,status:x.Table?.TableStatus,mode:env.DYNAMODB_MODE},null,2));}catch(e){if((e as {name?:string}).name==='ResourceNotFoundException')console.log(`${name}: missing`);else throw e;}}
else if(action==='reset'){if(env.DYNAMODB_MODE==='AWS'||env.NODE_ENV==='production')throw new Error('Refusing to reset an AWS or production database');try{await rawDdb.send(new DeleteTableCommand({TableName:name}));}catch(e){if((e as {name?:string}).name!=='ResourceNotFoundException')throw e;}await ensureTable();console.log(`Reset: ${name}`);}
else if(action==='seed'){await import('./seed.js');}
else throw new Error('Usage: db.ts init|seed|reset|status');

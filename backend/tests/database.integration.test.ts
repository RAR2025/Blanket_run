import { describe,it,expect } from 'vitest';
import { ensureTable } from '../src/database/schema.js';
import { get,id,put,record } from '../src/database/repository.js';
describe('DynamoDB Local integration',()=>{it('creates table idempotently and persists records',async()=>{await ensureTable();await ensureTable();const key=id();const item=record('TEST',`TEST#${key}`,'ITEM',{value:'persisted'});await put(item);expect((await get(item.pk,item.sk))?.value).toBe('persisted');});});

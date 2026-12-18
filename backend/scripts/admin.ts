import { createInterface } from 'node:readline/promises';
import { stdin,stdout } from 'node:process';
import argon2 from 'argon2';
import { ensureTable } from '../src/database/schema.js';
import { id,put,record } from '../src/database/repository.js';
const rl=createInterface({input:stdin,output:stdout});
const email=(await rl.question('Administrator email: ')).toLowerCase().trim();const name=await rl.question('Administrator name: ');const password=await rl.question('Password (12+ chars): ');rl.close();if(password.length<12)throw new Error('Password must be at least 12 characters');
await ensureTable();const userId=id();await put(record('USER',`USER#${userId}`,'PROFILE',{userId,name,email,passwordHash:await argon2.hash(password,{type:argon2.argon2id}),role:'PLATFORM_ADMIN',isActive:true,g1pk:`EMAIL#${email}`,g1sk:`USER#${userId}`}),'attribute_not_exists(pk)');await put(record('EMAIL',`EMAIL#${email}`,'UNIQUE',{userId}),'attribute_not_exists(pk)');console.log(`Created platform administrator ${email}`);


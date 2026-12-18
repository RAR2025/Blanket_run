import { app } from './app.js';
import { env } from './config/env.js';
import { ensureTable } from './database/schema.js';
import { startWorkers } from './workers/worker.js';
await ensureTable();
const stopWorkers=startWorkers();
const server=app.listen(env.PORT,()=>console.info(`Blanket Run API listening on :${env.PORT}`));
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{stopWorkers();server.close(()=>process.exit(0));});

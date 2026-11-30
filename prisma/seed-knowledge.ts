/**
 * Creates the initial knowledge base from content Lumora already publishes
 * (studio settings, published articles, website page copy) and queues it for
 * indexing. The backend worker embeds it (AI_EMBEDDING_PROVIDER / model).
 * Safe to run again: unchanged documents are left as they are.
 *
 *   pnpm db:seed:knowledge
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { syncWebsiteKnowledge } from '../src/modules/ai/knowledge/website-sync.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

try {
  const summary = await syncWebsiteKnowledge(prisma);
  console.log(
    `Knowledge sync: ${summary.created} created, ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.disabled} disabled (${summary.total} sources).`,
  );
  console.log('Start the backend to index them, or open /admin/ai/knowledge.');
} finally {
  await prisma.$disconnect();
}

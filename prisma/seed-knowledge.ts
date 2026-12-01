/**
 * Builds the knowledge base and queues it for indexing; the backend worker
 * embeds it (AI_EMBEDDING_PROVIDER / model). Two sources:
 *
 * 1. Website sync: studio settings, published packages and articles, page
 *    copy (same as "Đồng bộ từ website" in /admin/ai/knowledge).
 * 2. The Lumora handbook (prisma/knowledge/*): operating rules, preparation
 *    guides and FAQ. Documents an admin edited are left untouched.
 *
 * Safe to run again: unchanged documents are left as they are.
 *
 *   pnpm db:seed:knowledge
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { syncWebsiteKnowledge } from '../src/modules/ai/knowledge/website-sync.js';
import { seedHandbook } from './knowledge/handbook.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

try {
  const sync = await syncWebsiteKnowledge(prisma);
  console.log(
    `Website sync: ${sync.created} created, ${sync.updated} updated, ${sync.unchanged} unchanged, ${sync.disabled} disabled (${sync.total} sources).`,
  );
  const handbook = await seedHandbook(prisma);
  console.log(
    `Handbook: ${handbook.created} created, ${handbook.updated} updated, ${handbook.unchanged} unchanged (${handbook.total} documents).`,
  );
  if (handbook.keptAdminEdits.length)
    console.log(
      `Kept admin edits (not overwritten): ${handbook.keptAdminEdits.join(', ')}`,
    );
  console.log('Start the backend to index them, or open /admin/ai/knowledge.');
} finally {
  await prisma.$disconnect();
}

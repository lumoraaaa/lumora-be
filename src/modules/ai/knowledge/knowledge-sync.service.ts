import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { KnowledgeIndexerService } from './knowledge-indexer.service.js';
import { syncWebsiteKnowledge } from './website-sync.js';

@Injectable()
export class KnowledgeSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly indexer: KnowledgeIndexerService,
  ) {}

  async syncWebsite(userId?: string) {
    const summary = await syncWebsiteKnowledge(this.prisma, { userId });
    this.indexer.kick();
    return summary;
  }
}

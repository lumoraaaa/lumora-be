import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { StudioModule } from '../studio/studio.module.js';
import { AdminAiController, AiController } from './ai.controller.js';
import { AiConversationsService } from './ai-conversations.service.js';
import { AiLimitsService } from './ai-limits.service.js';
import { AiSettingsService } from './ai-settings.service.js';
import { ChatOrchestrator } from './orchestrator/chat-orchestrator.service.js';
import { AvailabilityTools } from './tools/availability.tools.js';
import { CatalogTools } from './tools/catalog.tools.js';
import { StudioTools } from './tools/studio.tools.js';
import { ToolRegistry } from './tools/tool-registry.js';
import { KnowledgeTools } from './tools/knowledge.tools.js';
import { EmbeddingService } from './knowledge/embeddings/embedding.service.js';
import { KnowledgeDocumentsService } from './knowledge/knowledge-documents.service.js';
import { KnowledgeIndexerService } from './knowledge/knowledge-indexer.service.js';
import { KnowledgeRetrievalService } from './knowledge/knowledge-retrieval.service.js';
import { KnowledgeStatsService } from './knowledge/knowledge-stats.service.js';
import { KnowledgeSyncService } from './knowledge/knowledge-sync.service.js';
import {
  AiPlaygroundController,
  KnowledgeAdminController,
} from './knowledge/knowledge.controller.js';

/**
 * Customer assistant (docs/AI_ASSISTANT_PLAN.md) and its knowledge base /
 * RAG pipeline (docs/ai-knowledge-base.md). Tools are read-only and reuse
 * public catalog, studio and availability services.
 */
@Module({
  imports: [CatalogModule, StudioModule, AvailabilityModule],
  controllers: [
    AiController,
    AdminAiController,
    KnowledgeAdminController,
    AiPlaygroundController,
  ],
  providers: [
    AiSettingsService,
    AiLimitsService,
    AiConversationsService,
    ChatOrchestrator,
    CatalogTools,
    StudioTools,
    AvailabilityTools,
    KnowledgeTools,
    ToolRegistry,
    EmbeddingService,
    KnowledgeIndexerService,
    KnowledgeRetrievalService,
    KnowledgeDocumentsService,
    KnowledgeSyncService,
    KnowledgeStatsService,
  ],
  exports: [AiSettingsService],
})
export class AiModule {}

import type { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import type { ScopeLevel } from './orchestrator/scope.js';

/** Settings the orchestrator and tools read for one turn. */
export interface AiRuntimeSettings {
  enabled: boolean;
  guestEnabled: boolean;
  provider: string;
  model: string;
  temperature: number;
  maxOutputTokens: number;
  maxToolCallsPerTurn: number;
  maxModelCallsPerTurn: number;
  maxUserTurns: number;
  maxContextTokens: number;
  maxLookaheadDays: number;
  dailyBudgetMicroUsd: number;
  conversationBudgetMicroUsd: number;
  modelPricing: unknown;
  activePromptVersionId: string | null;
  ragTopK: number;
  ragMinScore: number;
  ragMaxContextTokens: number;
  ragHybrid: boolean;
  scopeStrictness: ScopeLevel;
}

export interface PackageCardView {
  id: string;
  slug: string;
  name: string;
  category: { slug: string; name: string };
  summary: string | null;
  priceVnd: number;
  priceLabel: string;
  durationMinutes: number;
  deliveredPhotoCount: number;
  editedPhotoCount: number;
  deliveryDays: number;
  styleTags: string[];
  coverImageUrl: string | null;
  url: string;
  addOns: { id: string; name: string; priceVnd: number; priceLabel: string }[];
}

export interface AvailabilityDayView {
  date: string;
  label: string;
  status: 'AVAILABLE' | 'STUDIO_CLOSED' | 'FULLY_BOOKED' | 'PAST';
  slots: { startAt: string; endAt: string; label: string }[];
}

/**
 * Structured content rendered by the chat widget. Built by the server from
 * validated tool results only; the model never writes these.
 */
export type UiBlock =
  | { v: 1; type: 'service_cards'; items: PackageCardView[] }
  | {
      v: 1;
      type: 'time_slots';
      package: { id: string; slug: string; name: string };
      durationMinutes: number;
      days: AvailabilityDayView[];
      bookingUrl: string;
    }
  | {
      v: 1;
      type: 'price_breakdown';
      packageName: string;
      packageSlug: string;
      basePriceLabel: string;
      addOns: { name: string; priceLabel: string }[];
      totalVnd: number;
      totalLabel: string;
      paymentNote: string;
    }
  | {
      v: 1;
      type: 'human_support';
      contactPhone: string | null;
      contactEmail: string | null;
      address: string | null;
      supportUrl: string | null;
      loginUrl: string | null;
    }
  | {
      v: 1;
      type: 'actions';
      items: { kind: 'OPEN_PAGE' | 'LOGIN'; label: string; href: string }[];
    }
  | {
      v: 1;
      type: 'sources';
      /** True when the reply cites these documents; false = consulted only. */
      cited: boolean;
      items: {
        citationIds: string[];
        documentId: string;
        title: string;
        category: string;
        /** Only for publicly linkable documents. */
        url: string | null;
      }[];
    };

export type ToolErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'STUDIO_CLOSED'
  | 'OUT_OF_RANGE'
  | 'POLICY_BLOCKED'
  | 'LIMIT_REACHED'
  | 'TIMEOUT'
  | 'INTERNAL';

export type ToolResult =
  | { ok: true; data: unknown; ui?: UiBlock[] }
  | {
      ok: false;
      error: { code: ToolErrorCode; message: string; retryable: boolean };
      ui?: UiBlock[];
    };

/** Booking draft the server keeps from tool results. */
export interface ConversationState {
  packageId?: string;
  packageSlug?: string;
  packageName?: string;
  date?: string;
  addOnIds?: string[];
}

/** A knowledge passage retrieved in the current turn, by citation id. */
export interface TurnSource {
  citationId: string;
  documentId: string;
  title: string;
  category: string;
  url: string | null;
}

/** Per-turn scratch space shared by the tools of one assistant reply. */
export interface TurnScratch {
  sources: Map<string, TurnSource>;
  nextCitation: number;
}

export interface ToolContext {
  user?: AuthUser;
  conversationId: string;
  now: Date;
  settings: AiRuntimeSettings;
  state: ConversationState;
  /** Earlier customer messages of this conversation (oldest first). */
  history: string[];
  channel: 'WEB' | 'PLAYGROUND';
  turn: TurnScratch;
}

export interface ToolDefinition<Input = any> {
  name: string;
  /** Shown in the widget while the tool runs. */
  label: string;
  description: string;
  schema: z.ZodType<Input>;
  /** `customer` tools require a signed-in CUSTOMER. */
  audience: 'public' | 'customer';
  run(input: Input, context: ToolContext): Promise<ToolResult>;
  /** Updates the booking draft after a successful call. */
  updateState?(
    input: Input,
    result: ToolResult,
    state: ConversationState,
  ): ConversationState;
}

/** Events streamed to the widget over SSE. */
export type ChatStreamEvent =
  | { type: 'message.start'; messageId: string }
  | { type: 'text.delta'; text: string }
  | {
      type: 'tool.status';
      name: string;
      label: string;
      state: 'running' | 'done' | 'error';
    }
  | { type: 'ui.block'; block: UiBlock }
  | { type: 'quick_replies'; items: string[] }
  | { type: 'message.end'; messageId: string; finishReason: string }
  | { type: 'error'; code: string; message: string; fallback?: UiBlock[] };

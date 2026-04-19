import { z } from "zod";
import {
  JsonValueSchema,
  NonEmptyStringSchema,
  NonNegativeIntSchema,
  NullableNonEmptyStringSchema,
  NullableStringSchema
} from "./common.js";
import { ProtocolValidationError } from "./errors.js";
import { CollaborationModeSchema, ThreadConversationStateSchema } from "./thread.js";

export const AppServerThreadListItemSchema = z
  .object({
    id: NonEmptyStringSchema,
    preview: z.string(),
    name: NullableStringSchema.optional(),
    modelProvider: z.string().optional(),
    status: JsonValueSchema.optional(),
    agentNickname: NullableStringSchema.optional(),
    agentRole: NullableStringSchema.optional(),
    ephemeral: z.boolean().optional(),
    createdAt: NonNegativeIntSchema,
    updatedAt: NonNegativeIntSchema,
    path: z.string().optional(),
    cwd: z.string().optional(),
    cliVersion: z.string().optional(),
    source: z.string().optional(),
    gitInfo: z.unknown().nullable().optional(),
    turns: z.array(z.unknown()).optional()
  })
  .strict();

export const AppServerListThreadsResponseSchema = z
  .object({
    data: z.array(AppServerThreadListItemSchema),
    nextCursor: z.string().nullable().optional(),
    pages: NonNegativeIntSchema.optional(),
    truncated: z.boolean().optional()
  })
  .strict();

export const AppServerReadThreadResponseSchema = z
  .object({
    thread: ThreadConversationStateSchema
  })
  .strict();

export const AppServerModelReasoningEffortSchema = z
  .object({
    reasoningEffort: NonEmptyStringSchema,
    description: z.string()
  })
  .strict();

export const AppServerModelSchema = z
  .object({
    id: NonEmptyStringSchema,
    model: NonEmptyStringSchema,
    upgrade: z.union([NonEmptyStringSchema, z.null()]),
    upgradeInfo: JsonValueSchema.optional(),
    displayName: z.string(),
    description: z.string(),
    supportedReasoningEfforts: z.array(AppServerModelReasoningEffortSchema),
    defaultReasoningEffort: NonEmptyStringSchema,
    inputModalities: z.array(NonEmptyStringSchema),
    supportsPersonality: z.boolean(),
    isDefault: z.boolean(),
    availabilityNux: JsonValueSchema.optional(),
    hidden: z.boolean().optional()
  })
  .strict();

export const AppServerListModelsResponseSchema = z
  .object({
    data: z.array(AppServerModelSchema),
    nextCursor: z.union([z.string(), z.null()])
  })
  .strict();

export const AppServerCollaborationModeListItemSchema = z
  .object({
    name: z.string(),
    mode: NonEmptyStringSchema,
    model: NullableNonEmptyStringSchema,
    reasoning_effort: NullableNonEmptyStringSchema,
    developer_instructions: JsonValueSchema.optional()
  })
  .strict();

export const AppServerCollaborationModeListResponseSchema = z
  .object({
    data: z.array(AppServerCollaborationModeListItemSchema)
  })
  .strict();

export const AppServerStartThreadRequestSchema = z
  .object({
    cwd: z.string(),
    model: z.string().optional(),
    modelProvider: z.string().optional(),
    personality: z.string().optional(),
    sandbox: z.string().optional(),
    approvalPolicy: z.string().optional(),
    ephemeral: z.boolean().optional()
  })
  .strict();

export const AppServerSandboxResponseSchema = z
  .object({
    type: z.enum(["dangerFullAccess", "readOnly", "externalSandbox", "workspaceWrite"]),
    writableRoots: z.array(z.string()).optional(),
    readOnlyAccess: z
      .object({
        type: NonEmptyStringSchema,
        roots: z.array(z.string()).optional()
      })
      .strict()
      .optional(),
    excludeSlashTmp: z.boolean().optional(),
    excludeTmpdirEnvVar: z.boolean().optional(),
    networkAccess: z.boolean().optional()
  })
  .strict();

export const AppServerSandboxPolicySchema = z
  .object({
    type: z.enum(["danger-full-access", "read-only", "external-sandbox", "workspace-write"]),
    writableRoots: z.array(z.string()).optional(),
    readOnlyAccess: z
      .object({
        type: NonEmptyStringSchema,
        roots: z.array(z.string()).optional()
      })
      .strict()
      .optional(),
    excludeSlashTmp: z.boolean().optional(),
    excludeTmpdirEnvVar: z.boolean().optional(),
    networkAccess: z.boolean().optional()
  })
  .strict();

export const AppServerResumeThreadRequestSchema = z
  .object({
    threadId: NonEmptyStringSchema
  })
  .strict();

export const AppServerStartThreadResponseSchema = z
  .object({
    thread: AppServerThreadListItemSchema,
    model: z.string().optional(),
    modelProvider: z.string().optional(),
    cwd: z.string().optional(),
    approvalPolicy: z.string().optional(),
    sandbox: AppServerSandboxResponseSchema.optional(),
    reasoningEffort: z.string().optional()
  })
  .strict();

export const AppServerResumeThreadResponseSchema = AppServerStartThreadResponseSchema;

export const AppServerSendUserMessageItemSchema = z
  .object({
    type: z.literal("text"),
    data: z
      .object({
        text: z.string()
      })
      .strict()
  })
  .strict();

export const AppServerSendUserMessageRequestSchema = z
  .object({
    conversationId: NonEmptyStringSchema,
    items: z.array(AppServerSendUserMessageItemSchema).min(1)
  })
  .strict();

export const AppServerSendUserMessageResponseSchema = z.object({}).strict();

export const AppServerSendUserTurnRequestSchema = z
  .object({
    conversationId: NonEmptyStringSchema,
    cwd: z.string(),
    approvalPolicy: z.string(),
    sandboxPolicy: AppServerSandboxPolicySchema,
    model: z.string(),
    summary: z.string(),
    effort: z.string().optional(),
    items: z.array(AppServerSendUserMessageItemSchema).min(1)
  })
  .strict();

export const AppServerSendUserTurnResponseSchema = z.object({}).strict();

export const AppServerSetModeRequestSchema = z
  .object({
    conversationId: NonEmptyStringSchema,
    collaborationMode: CollaborationModeSchema
  })
  .strict();

export type AppServerListThreadsResponse = z.infer<typeof AppServerListThreadsResponseSchema>;
export type AppServerReadThreadResponse = z.infer<typeof AppServerReadThreadResponseSchema>;
export type AppServerListModelsResponse = z.infer<typeof AppServerListModelsResponseSchema>;
export type AppServerCollaborationModeListResponse = z.infer<
  typeof AppServerCollaborationModeListResponseSchema
>;
export type AppServerStartThreadResponse = z.infer<typeof AppServerStartThreadResponseSchema>;
export type AppServerResumeThreadResponse = z.infer<typeof AppServerResumeThreadResponseSchema>;
export type AppServerSandboxResponse = z.infer<typeof AppServerSandboxResponseSchema>;
export type AppServerSandboxPolicy = z.infer<typeof AppServerSandboxPolicySchema>;

export function parseAppServerListThreadsResponse(
  value: unknown
): AppServerListThreadsResponse {
  const result = AppServerListThreadsResponseSchema.safeParse(value);
  if (!result.success) {
    throw ProtocolValidationError.fromZod("AppServerListThreadsResponse", result.error);
  }
  return result.data;
}

export function parseAppServerReadThreadResponse(value: unknown): AppServerReadThreadResponse {
  const result = AppServerReadThreadResponseSchema.safeParse(value);
  if (!result.success) {
    throw ProtocolValidationError.fromZod("AppServerReadThreadResponse", result.error);
  }
  return result.data;
}

export function parseAppServerListModelsResponse(value: unknown): AppServerListModelsResponse {
  const result = AppServerListModelsResponseSchema.safeParse(value);
  if (!result.success) {
    throw ProtocolValidationError.fromZod("AppServerListModelsResponse", result.error);
  }
  return result.data;
}

export function parseAppServerCollaborationModeListResponse(
  value: unknown
): AppServerCollaborationModeListResponse {
  const result = AppServerCollaborationModeListResponseSchema.safeParse(value);
  if (!result.success) {
    throw ProtocolValidationError.fromZod(
      "AppServerCollaborationModeListResponse",
      result.error
    );
  }
  return result.data;
}

export function parseAppServerStartThreadResponse(value: unknown): AppServerStartThreadResponse {
  const result = AppServerStartThreadResponseSchema.safeParse(value);
  if (!result.success) {
    throw ProtocolValidationError.fromZod("AppServerStartThreadResponse", result.error);
  }
  return result.data;
}

export function parseAppServerResumeThreadResponse(
  value: unknown
): AppServerResumeThreadResponse {
  const result = AppServerResumeThreadResponseSchema.safeParse(value);
  if (!result.success) {
    throw ProtocolValidationError.fromZod("AppServerResumeThreadResponse", result.error);
  }
  return result.data;
}

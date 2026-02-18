import { CollaborationModeSchema } from "@farfield/protocol";
import { z } from "zod";

export const AuthErrorCodeSchema = z.enum([
  "AUTH_REQUIRED",
  "AUTH_INVALID",
  "AUTH_EXPIRED",
  "DEBUG_DISABLED_REMOTE"
]);

export const AuthErrorBodySchema = z
  .object({
    ok: z.literal(false),
    error: z.string(),
    code: AuthErrorCodeSchema
  })
  .strict();

export const LoginBodySchema = z
  .object({
    pin: z.string().min(1).max(128)
  })
  .strict();

export const LoginResponseSchema = z
  .object({
    ok: z.literal(true),
    expiresAt: z.string().nullable()
  })
  .strict();

export const LogoutResponseSchema = z
  .object({
    ok: z.literal(true)
  })
  .strict();

export const AuthSessionResponseSchema = z
  .object({
    ok: z.literal(true),
    authenticated: z.boolean(),
    expiresAt: z.string().nullable(),
    requiresAuth: z.boolean(),
    remoteRequest: z.boolean(),
    debugAvailable: z.boolean(),
    fullControlAvailable: z.literal(true)
  })
  .strict();

export const RemoteStatusResponseSchema = z
  .object({
    ok: z.literal(true),
    tailscaleInstalled: z.boolean(),
    tailscaleIps: z.array(z.string()),
    host: z.string(),
    port: z.number().int().positive()
  })
  .strict();

export const SetModeBodySchema = z
  .object({
    ownerClientId: z.string().optional(),
    collaborationMode: CollaborationModeSchema
  })
  .strict();

export const StartThreadBodySchema = z
  .object({
    cwd: z.string().optional(),
    model: z.string().optional(),
    modelProvider: z.string().optional(),
    personality: z.string().optional(),
    sandbox: z.string().optional(),
    approvalPolicy: z.string().optional(),
    ephemeral: z.boolean().optional()
  })
  .strict();

export const SendMessageBodySchema = z
  .object({
    ownerClientId: z.string().optional(),
    text: z.string().min(1),
    cwd: z.string().optional(),
    isSteering: z.boolean().optional()
  })
  .strict();

export const SubmitUserInputBodySchema = z
  .object({
    ownerClientId: z.string().optional(),
    requestId: z.number().int().nonnegative(),
    response: z.unknown()
  })
  .strict();

export const InterruptBodySchema = z
  .object({
    ownerClientId: z.string().optional()
  })
  .strict();

export const TraceStartBodySchema = z
  .object({
    label: z.string().min(1).max(120)
  })
  .strict();

export const TraceMarkBodySchema = z
  .object({
    note: z.string().max(500)
  })
  .strict();

export const ReplayBodySchema = z
  .object({
    entryId: z.string().min(1),
    waitForResponse: z.boolean().optional()
  })
  .strict();

export function parseBody<Schema extends z.ZodTypeAny>(
  schema: Schema,
  value: unknown
): z.infer<Schema> {
  return schema.parse(value);
}

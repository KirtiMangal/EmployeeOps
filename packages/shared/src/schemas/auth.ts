import { z } from 'zod';

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  org_slug: z.string().min(1).optional(),
});

export const RefreshRequestSchema = z.object({
  refresh_token: z.string().min(1),
});

export const LogoutRequestSchema = z.object({
  refresh_token: z.string().min(1),
});

export const MfaVerifyRequestSchema = z.object({
  mfa_token: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'Expected 6-digit TOTP code'),
});

export const MfaEnableRequestSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Expected 6-digit TOTP code'),
});

export const PasswordForgotRequestSchema = z.object({
  email: z.string().email(),
  org_slug: z.string().min(1).optional(),
});

export const PasswordResetRequestSchema = z.object({
  token: z.string().min(1),
  new_password: z.string().min(12).max(128),
});

export const BootstrapOrgRequestSchema = z.object({
  org_name: z.string().min(2).max(120),
  org_slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens'),
  country: z.string().min(2).max(80).default('IN'),
  timezone: z.string().min(1).max(80).default('Asia/Kolkata'),
  admin_email: z.string().email(),
  admin_password: z.string().min(12).max(128),
  admin_first_name: z.string().min(1).max(80),
  admin_last_name: z.string().min(1).max(80),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequestSchema>;
export type BootstrapOrgRequest = z.infer<typeof BootstrapOrgRequestSchema>;

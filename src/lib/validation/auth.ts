import { z } from "zod";

const email = z
  .email("Enter a valid email address.")
  .max(254)
  .transform((e) => e.toLowerCase());

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(128),
});

/** Mirrors the Supabase password policy (supabase/config.jsonc) so users get errors before a round trip. */
export const signupSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(120),
  email,
  password: z
    .string()
    .min(10, "Use at least 10 characters.")
    .max(128)
    .regex(/[a-z]/, "Include a lowercase letter.")
    .regex(/[A-Z]/, "Include an uppercase letter.")
    .regex(/[0-9]/, "Include a number."),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.infer<typeof signupSchema>;

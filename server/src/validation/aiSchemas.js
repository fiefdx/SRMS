/** Request rules for the AI endpoints. */
import { z } from 'zod';

/* The diets the assistant knows how to filter by; the same words the menu's dietary tags use. */
export const DIET_TAGS = ['vegetarian', 'vegan', 'gluten-free', 'dairy-free', 'nut-free', 'spicy'];

export const askSchema = z
  .object({
    question: z.string().trim().min(2, 'Type a question').max(300, 'Keep the question under 300 characters'),
    /*
     * What the customer has saved as their dietary preference. It is not a filter the client applies to
     * the answer - it is an input to the question, so "what do you recommend?" without naming a diet still
     * lands on a dish this customer can eat. Optional: an anonymous visitor has none, and the question then
     * has to name the diet itself.
     */
    preferences: z
      .object({
        dietary: z.array(z.enum(DIET_TAGS)).max(3).default([]),
      })
      .strict()
      .optional(),
  })
  .strict();

export const analyseFeedbackSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(500).default(100),
    force: z.boolean().default(false),
  })
  .strict();

export const feedbackBriefQuerySchema = z
  .object({
    provider: z.enum(['local', 'ai']).default('local'),
  })
  .strict();

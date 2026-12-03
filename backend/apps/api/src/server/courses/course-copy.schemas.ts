import { z } from "zod";
import { mutationBodySchema } from "@atlas/membership/schemas/shared";

/**
 * Copying a course, section or lesson, and starting a course from a template
 * (S3.9). Shared rules and the layouts are in `course-copy.contract.ts`.
 */

export const duplicateCourseBodySchema = mutationBodySchema({
  /** The copy's name; "<title> (copy)" when left out. */
  title: z.string().trim().min(1).max(200).optional(),
  /** Keep the copy as a template instead of a course. */
  asTemplate: z.boolean().optional(),
  /** When starting a course from a template, its own details. */
  description: z.string().trim().max(5000).nullable().optional(),
  shortDescription: z.string().trim().max(500).optional(),
  category: z.string().trim().max(100).optional(),
  instructorMembershipIds: z.array(z.uuid()).max(20).optional(),
});

export type DuplicateCourseBody = z.output<typeof duplicateCourseBodySchema>;

export const duplicateCourseResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    title: z.string(),
    isTemplate: z.boolean(),
    sections: z.number().int().nonnegative(),
    lessons: z.number().int().nonnegative(),
  }),
});

export type DuplicateCourseResponse = z.infer<typeof duplicateCourseResponseSchema>;

export const duplicateModuleBodySchema = mutationBodySchema({});

export const duplicateModuleResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    courseId: z.uuid(),
    title: z.string(),
    position: z.number().int().positive(),
    lessons: z.number().int().nonnegative(),
  }),
});

export const duplicateLessonBodySchema = mutationBodySchema({
  /** Another section, in this course or another; the lesson's own section when left out. */
  targetModuleId: z.uuid().optional(),
});

export type DuplicateLessonBody = z.output<typeof duplicateLessonBodySchema>;

export const duplicateLessonResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    moduleId: z.uuid(),
    courseId: z.uuid(),
    title: z.string(),
    position: z.number().int().positive(),
  }),
});

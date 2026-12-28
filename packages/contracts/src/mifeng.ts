import { z } from 'zod';

const ref = z.string().min(1).max(128);
const label = z.string().trim().min(1).max(300);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
  );
export const MifengContextSchema = z.strictObject({
  sessionId: ref,
  sourceChildId: ref,
  accountId: ref,
  accountLabel: label,
  studentId: ref,
  studentLabel: label,
  mode: z.enum(['real', 'synthetic']),
});
export const MifengConnectionSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('disconnected'),
    writesEnabled: z.literal(false),
  }),
  z.strictObject({
    status: z.literal('connected'),
    writesEnabled: z.boolean(),
    context: MifengContextSchema,
  }),
]);
export const MifengStudentChoiceSchema = z.strictObject({
  id: ref,
  label,
  classLabel: label,
  current: z.boolean(),
});
export const MifengStudentsSchema = z.discriminatedUnion('supported', [
  z.strictObject({ supported: z.literal(false) }),
  z
    .strictObject({
      supported: z.literal(true),
      revision: ref,
      items: z.array(MifengStudentChoiceSchema).max(100),
      selectedId: ref.nullable(),
    })
    .refine(
      (v) =>
        new Set(v.items.map((item) => item.id)).size === v.items.length &&
        v.items.every((item) => item.current === (item.id === v.selectedId)) &&
        (v.selectedId === null ||
          v.items.some((item) => item.id === v.selectedId)),
    ),
]);
export const MifengSelectStudentSchema = z.strictObject({
  id: ref,
  revision: ref,
});
export const MifengQuestionSchema = z
  .strictObject({
    id: ref,
    label,
    kind: z.enum(['image', 'audio']),
    required: z.boolean(),
    maxFiles: z.number().int().min(1).max(20),
    maxBytes: z
      .number()
      .int()
      .min(1)
      .max(16 * 1024 * 1024),
    mimeTypes: z
      .array(
        z
          .string()
          .regex(
            /^(image\/(png|jpeg|gif|webp)|audio\/(wav|mpeg|mp4|aac|amr|ogg|webm))$/,
          ),
      )
      .min(1)
      .max(11),
  })
  .refine((q) => q.mimeTypes.every((mime) => mime.startsWith(q.kind + '/')));
export const MifengTaskSchema = z
  .strictObject({
    id: ref,
    kind: z.enum(['homework', 'clock']),
    date,
    version: ref,
    studentId: ref,
    title: label,
    classLabel: label,
    state: z.enum(['open', 'submitted', 'closed', 'unsupported']),
    expiresAt: z.number().int().positive(),
    questions: z.array(MifengQuestionSchema).max(20),
  })
  .refine(
    (t) =>
      (t.state === 'unsupported' || t.questions.length > 0) &&
      new Set(t.questions.map((q) => q.id)).size === t.questions.length,
  );
export const MifengTaskSummarySchema = z.strictObject({
  id: ref,
  kind: z.enum(['homework', 'clock', 'smart']),
  date,
  studentId: ref,
  title: label,
  classLabel: label,
  state: z.enum(['open', 'submitted', 'closed', 'unsupported', 'unverified']),
});
export const MifengReadonlyTaskSchema = MifengTaskSummarySchema.extend({
  readOnly: z.literal(true),
  description: z.string().max(4000).optional(),
});
export const MifengTaskDetailSchema = z.union([
  MifengTaskSchema,
  MifengReadonlyTaskSchema,
]);
export const MifengTaskPageSchema = z.strictObject({
  items: z.array(z.union([MifengTaskSchema, MifengTaskSummarySchema])).max(100),
  nextCursor: z.string().min(1).max(512).nullable(),
});
export const MifengListQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
});
export const MifengTaskQuerySchema = z.strictObject({ taskId: ref });
export const MifengSourceSchema = z.strictObject({
  childId: ref,
  sessionId: ref,
  id: ref,
  date,
});
export const MifengBindingSchema = z
  .strictObject({
    questionId: ref,
    indexes: z.array(z.number().int().min(0).max(99)).min(1).max(20),
  })
  .refine((b) => new Set(b.indexes).size === b.indexes.length);
export const MifengPreviewRequestSchema = z
  .strictObject({
    source: MifengSourceSchema,
    taskId: ref,
    bindings: z.array(MifengBindingSchema).min(1).max(20),
  })
  .refine(
    (v) =>
      new Set(v.bindings.map((b) => b.questionId)).size === v.bindings.length &&
      v.bindings.reduce((n, b) => n + b.indexes.length, 0) <= 20,
  );
export const MifengSummarySchema = z.strictObject({
  source: MifengSourceSchema,
  sourceChild: label,
  account: label,
  student: label,
  task: MifengTaskSchema,
  bindings: z.array(MifengBindingSchema).max(20),
});
export const MifengPreviewSchema = z.strictObject({
  ticketId: ref,
  secret: z.string().regex(/^[a-f0-9]{64}$/),
  expiresAt: z.number(),
  summary: MifengSummarySchema,
});
export const MifengConfirmSchema = z.strictObject({
  ticketId: ref,
  secret: z.string().regex(/^[a-f0-9]{64}$/),
  confirmed: z.literal(true),
});
export const MifengRecordSchema = z.strictObject({
  id: ref,
  createdAt: z.number(),
  status: z.enum(['sending', 'unknown', 'accepted', 'verified', 'failed']),
  summary: MifengSummarySchema,
});
export const MifengRecordsSchema = z.strictObject({
  items: z.array(MifengRecordSchema).max(100),
});
export type MifengContext = z.infer<typeof MifengContextSchema>;
export type MifengStudents = z.infer<typeof MifengStudentsSchema>;
export type MifengSelectStudent = z.infer<typeof MifengSelectStudentSchema>;
export type MifengTask = z.infer<typeof MifengTaskSchema>;
export type MifengTaskSummary = z.infer<typeof MifengTaskSummarySchema>;
export type MifengReadonlyTask = z.infer<typeof MifengReadonlyTaskSchema>;
export type MifengTaskDetail = z.infer<typeof MifengTaskDetailSchema>;
export type MifengPreviewRequest = z.infer<typeof MifengPreviewRequestSchema>;
export type MifengPreview = z.infer<typeof MifengPreviewSchema>;
export type MifengRecord = z.infer<typeof MifengRecordSchema>;

import type { PluginSubmission } from "learnharness-plugin-api";

export interface DrawingImage { readonly type: "image"; readonly mimeType: "image/png"; readonly data: string }

/** Append to the existing native image channel of the learner's own input,
 * the same way the Drawing Pad core plugin does. Text, selections, confidence
 * and plugin JSON are passed through untouched. */
export function appendDrawings(input: PluginSubmission, images: readonly DrawingImage[]): PluginSubmission {
  if (!images.length) return input;
  switch (input.type) {
    case "text": case "thinking": return { ...input, content: { ...input.content, images: [...input.content.images, ...images] } };
    case "answer": return { ...input, answer: { ...input.answer, images: [...input.answer.images, ...images] } };
    case "plugin-question-answer": return { ...input, answerImages: [...input.answerImages, ...images] };
    case "plugin-problem-submission": return { ...input, submissionImages: [...input.submissionImages, ...images] };
  }
}

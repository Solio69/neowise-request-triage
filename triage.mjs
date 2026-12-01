const MODEL_TIMEOUT_MS = 300;
const ALLOWED_TOPICS = new Set(["delivery", "pricing", "other"]);
const MANUAL_REVIEW_RESULT = Object.freeze({
  status: "manual_review",
  topic: null,
  draft: null,
});

function isValidClassification(classification) {
  return classification !== null
    && typeof classification === "object"
    && !Array.isArray(classification)
    && ALLOWED_TOPICS.has(classification.topic)
    && typeof classification.draft === "string"
    && Boolean(classification.draft.trim());
}

/**
 * Классификатор принимает AbortSignal и возвращает JSON-строку.
 * @param {{ classify: (text: string, options: { signal: AbortSignal }) => Promise<string> }} dependencies
 */
export function createTriageService({ classify }) {
  if (typeof classify !== "function") {
    throw new TypeError("Не передана функция классификации");
  }

  return async function triageText(text) {
    try {
      const rawResponse = await classify(text, {
        signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
      });
      const classification = JSON.parse(rawResponse);
      if (!isValidClassification(classification)) return MANUAL_REVIEW_RESULT;

      return {
        status: "ready",
        topic: classification.topic,
        draft: classification.draft,
      };
    } catch {
      return MANUAL_REVIEW_RESULT;
    }
  };
}

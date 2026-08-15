import type { TranscriptType } from "../types/messages";

export type TranscriptBufferState = {
  sourceLines: string[];
  translationLines: string[];
  currentSource: string;
  currentTranslation: string;
};

export const EMPTY_TRANSCRIPT_BUFFER: TranscriptBufferState = {
  sourceLines: [],
  translationLines: [],
  currentSource: "",
  currentTranslation: ""
};

/**
 * Realtime translation usually arrives as deltas. The service can emit a stream
 * without an explicit final event, so completed sentence punctuation also moves
 * text into the stable history. An explicit final always flushes the remainder.
 */
export function appendTranscriptDelta(
  state: TranscriptBufferState,
  transcriptType: TranscriptType,
  delta: string,
  final = false,
  maxLines = 3
): TranscriptBufferState {
  if (delta.length === 0 && !final) {
    return state;
  }

  if (transcriptType === "source") {
    const next = appendText(state.sourceLines, state.currentSource, delta, final, maxLines);
    return {
      ...state,
      sourceLines: next.lines,
      currentSource: next.current
    };
  }

  const next = appendText(
    state.translationLines,
    state.currentTranslation,
    delta,
    final,
    maxLines
  );
  return {
    ...state,
    translationLines: next.lines,
    currentTranslation: next.current
  };
}

export function getVisibleTranscriptLines(
  state: TranscriptBufferState,
  transcriptType: TranscriptType,
  maxLines = 3
): string[] {
  const lines =
    transcriptType === "source"
      ? [...state.sourceLines, state.currentSource]
      : [...state.translationLines, state.currentTranslation];

  return trimLines(
    lines.map((line) => line.trim()).filter((line) => line.length > 0),
    maxLines
  );
}

type BufferedText = { lines: string[]; current: string };

function appendText(
  lines: string[],
  current: string,
  delta: string,
  final: boolean,
  maxLines: number
): BufferedText {
  const { completed, remainder } = splitCompletedSentences(`${current}${delta}`);
  const stableLines = [...lines, ...completed];

  if (final && remainder.trim() !== "") {
    stableLines.push(remainder);
  }

  return {
    lines: trimLines(stableLines, maxLines),
    current: final ? "" : remainder
  };
}

function splitCompletedSentences(value: string): { completed: string[]; remainder: string } {
  const completed: string[] = [];
  const sentenceEnd = /[。！？!?]+[”’」』）】〕〉》]*\s*/g;
  let start = 0;

  for (const match of value.matchAll(sentenceEnd)) {
    const end = (match.index ?? 0) + match[0].length;
    const sentence = value.slice(start, end).trim();

    if (sentence !== "") {
      completed.push(sentence);
    }

    start = end;
  }

  return {
    completed,
    remainder: value.slice(start)
  };
}

function trimLines(lines: string[], maxLines: number): string[] {
  return lines.slice(Math.max(0, lines.length - maxLines));
}

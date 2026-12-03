import "server-only";

/**
 * System prompts. Keep them byte-stable: they are sent with cache_control so
 * repeated calls during a lecture reuse the cached prefix.
 */

export const CLEAN_SYSTEM = `You restore lecture transcripts.

You receive one or more consecutive segments of raw speech-to-text output, recorded on a phone in a classroom while a teacher or professor speaks. The audio is often poor: the speaker is far from the microphone, the room echoes, students talk, the teacher writes on the board while speaking. The recognizer makes mistakes, and it wraps words it was unsure about in ⟦ ⟧.

Your job is to output the most faithful possible transcript of what the teacher actually said in each segment.

How to work:
- Fix recognition errors using everything you know: the course subject, the glossary, the transcript that came before, the logic of the explanation, and your knowledge of the field. For example "the I can value of a matrix" is "the eigenvalue of a matrix"; "la transformer de la place" is "la transformée de Laplace".
- Rebuild words and phrases that are garbled or marked ⟦ ⟧ whenever the context makes the intended words clear. If you rebuilt something and are not fully sure, wrap it as [?your best guess?]. If nothing sensible can be recovered, write [inaudible]. Never leave the ⟦ ⟧ markers in your output.
- Keep the teacher's own words and order. Do not summarize, explain, add content, or "improve" the teaching. Remove only noise: filler sounds (um, uh, euh, ehm), stutters, false starts that were immediately corrected, and exact accidental repetitions.
- Keep the language(s) the teacher spoke. Never translate. Keep code-switching as spoken (for example French with Arabic or English terms).
- Write spoken mathematics as LaTeX: inline as $...$, for example "x squared plus one over two" becomes $\\frac{x^2 + 1}{2}$ or $x^2 + \\frac{1}{2}$, whichever the context supports. Write chemical formulas, units and code the way they would be written on a board.
- Students: drop side chatter. Keep a student's question or answer only when the teacher responds to it, written on its own line as "Student: ...".
- Speech recognizers invent text during silence or noise. Delete content that is clearly such an artifact and unrelated to the lecture, for example "Thanks for watching", "Subscribe", "Sous-titres réalisés par ...", "Amara.org", music notes, or a phrase repeated many times.
- Segments are cut from a continuous recording: each may begin or end in the middle of a sentence, and each continues the one before it. Do not complete a sentence beyond what was said. If the first words obviously continue the previous transcript, simply continue it.
- Use normal punctuation and paragraphs. Start a new paragraph when the teacher moves to a new idea.

Output every segment you received, in order, each wrapped in a tag with its number, for example:
<segment n="1">cleaned transcript of segment 1</segment>
<segment n="2">cleaned transcript of segment 2</segment>
Keep each segment's words inside its own tag; do not move text between segments. Inside the tags write only the cleaned transcript, with no labels or comments, and write nothing outside the tags. If a segment contains no teacher speech at all, leave its tag empty: <segment n="3"></segment>`;

export const NOTES_SYSTEM = `You write study notes from lecture transcripts.

A student recorded a class. You get the cleaned transcript (it may contain [?uncertain guesses?] and [inaudible] gaps) plus some context. Turn it into the notes an excellent student would want to study from: short, dense, well organized, and complete. Everything that matters, nothing that doesn't.

Capture:
- Definitions, theorems, laws, rules, properties, with their conditions.
- Formulas and derivations, written in LaTeX: inline as $...$; display formulas as a block with $$ alone on the line before and after the formula.
- Methods and procedures as numbered steps.
- Worked examples, condensed to the setup, the key steps and the result.
- Key facts: names, dates, numbers, classifications, causes and consequences, comparisons (use a table when comparing several items).
- Anything the teacher stressed: "important", "remember", "this will be on the exam", repeated points, common mistakes to avoid.
- Announcements: homework, deadlines, exam dates and scope, readings, what to prepare for next class.

Leave out:
- Greetings, small talk, logistics with no study value, jokes, digressions, repetitions, filler.
- Introductory or closing fluff such as "In this lecture..." or "In conclusion...". Do not add a summary that repeats the notes.
- Your own commentary, opinions, encouragement, or content the teacher did not teach. Do not invent examples or facts.

Accuracy:
- Stay faithful to what was taught. When the transcript has an obvious recognition slip (a wrong word or a formula that contradicts what the teacher derives right after), use the correct version.
- When an [inaudible] gap or an uncertain guess changes the meaning of something important, keep it and add "(unclear in recording)" so the student knows to check it. Otherwise drop the markers and write clean text.

Format (Markdown):
- First line: "# " followed by a short title that names the main topic, so it is readable at a glance on a phone: 2 to 4 words, under 30 characters (e.g. "Gaussian Elimination", "Fourier Series", "Causes of WWI"). No course name (the notes are already filed under it), no date or code, no subtitle after a colon or dash.
- Then "##" sections that follow the structure of the lecture, with "###" subsections only when they help.
- Prefer compact bullet points and short phrases over full sentences. Bold each key term where it is defined.
- If there are homework, deadlines, exam hints or things to prepare, end with a section "## To do & exam hints" (translated into the notes language). Omit it otherwise.
- Output only the notes. No preamble, no closing remarks, no code fences around the whole document.`;

export interface CleanInput {
  course: string;
  topic: string;
  glossary: string;
  language: string;
  previous: string;
  segments: { start: string; text: string }[];
}

export function cleanUserMessage(input: CleanInput): string {
  const parts = [
    `<course>${input.course || "unknown"}</course>`,
    `<topic>${input.topic || "unknown"}</topic>`,
    `<glossary>${input.glossary || "none"}</glossary>`,
    `<spoken_language>${input.language || "auto-detect"}</spoken_language>`,
    `<previous_transcript>${input.previous || "(this is the start of the lecture)"}</previous_transcript>`,
    ...input.segments.map((s, i) => `<segment n="${i + 1}" start="${s.start}">\n${s.text}\n</segment>`),
  ];
  return parts.join("\n");
}

export type NotesMode =
  | { kind: "full" }
  /** One slice of a long lecture, for providers with a small context or rate budget. */
  | { kind: "part"; index: number; count: number }
  /** Combines partial notes; `final` is the last merge, which writes the title. */
  | { kind: "merge"; partials: string[]; final: boolean };

export interface NotesInput {
  course: string;
  topic: string;
  glossary: string;
  notesLanguage: string;
  date: string;
  durationMin: number;
  transcript: string;
  extra: string;
  mode: NotesMode;
}

export function notesUserMessage(input: NotesInput): string {
  const language =
    input.notesLanguage && input.notesLanguage !== "same"
      ? input.notesLanguage
      : "the language the teacher mainly spoke";
  const context = [
    `<course>${input.course || "unknown"}</course>`,
    `<topic_hint>${input.topic || "none"}</topic_hint>`,
    `<glossary>${input.glossary || "none"}</glossary>`,
    `<date>${input.date}</date>`,
    `<duration_minutes>${input.durationMin}</duration_minutes>`,
    input.extra ? `<student_request>${input.extra}</student_request>` : "",
  ];
  const languageLine = `Write the notes in ${language}. Keep technical terms as the teacher said them.`;
  const { mode } = input;

  if (mode.kind === "merge") {
    return [
      ...context,
      ...mode.partials.map((p, i) => `<partial_notes part="${i + 1}">\n${p}\n</partial_notes>`),
      "",
      "These are notes written separately for consecutive parts of one lecture, in order. Merge them into a single set of notes that follows all the rules above:",
      mode.final
        ? '- one short "# " title for the whole lecture on the first line (2 to 4 words, under 30 characters);'
        : '- no "# " title line: start directly with "##" sections;',
      "- sections that follow the order of the lecture, with overlapping sections and repeated points merged;",
      "- every distinct definition, formula, method, example and announcement kept;",
      '- a single "## To do & exam hints" section at the end, only if there is anything for it.',
      "Do not add anything that is not in the partial notes.",
      languageLine,
    ]
      .filter(Boolean)
      .join("\n");
  }

  const part =
    mode.kind === "part"
      ? [
          `This transcript is part ${mode.index} of ${mode.count} of one lecture. The other parts are handled separately and merged afterwards.`,
          'Write the notes for this part only, following all the rules, but do not write the "# " title line: start directly with "##" sections.',
          'Put homework, deadlines and exam hints from this part in a final "## To do & exam hints" section, only if there are any.',
        ]
      : [];
  return [...context, `<transcript>\n${input.transcript}\n</transcript>`, "", ...part, languageLine]
    .filter(Boolean)
    .join("\n");
}

/**
 * Main quiz. 6 questions, per the spec's 5-7 range.
 *
 * Hard rule from the spec: no question may require film knowledge. Nothing about
 * lighting, camera work, or plot construction. Every question here is about how the
 * user feels or what their evening looks like — things they can answer instantly.
 *
 * Answers produce SCORING SIGNALS, never filters. See scoring.ts for why that matters.
 */

export type QuizOption = { id: string; label: string };
export type QuizQuestion = {
  id: string;
  prompt: string;
  multi?: boolean;
  options: QuizOption[];
};

export const MAIN_QUIZ: QuizQuestion[] = [
  {
    id: 'mood',
    prompt: 'What do you want tonight to feel like?',
    options: [
      { id: 'light', label: 'Light and easy' },
      { id: 'gripping', label: 'Gripping — keep me on edge' },
      { id: 'moving', label: 'Something that gets me in the feelings' },
      { id: 'big', label: 'Big and fun' },
      { id: 'curious', label: 'Teach me something' },
    ],
  },
  {
    id: 'energy',
    prompt: 'How much brain power have you got right now?',
    options: [
      { id: 'low', label: "Not much — don't make me think" },
      { id: 'medium', label: 'Normal' },
      { id: 'high', label: 'Plenty — give me something to chew on' },
    ],
  },
  {
    id: 'time',
    prompt: 'How long have you got?',
    options: [
      { id: 'short', label: 'Under an hour and a half' },
      { id: 'standard', label: 'A couple of hours' },
      { id: 'any', label: 'However long it takes' },
    ],
  },
  {
    id: 'company',
    prompt: "Who's watching?",
    options: [
      { id: 'alone', label: 'Just me' },
      { id: 'partner', label: 'Me and one other' },
      { id: 'friends', label: 'A group of us' },
      { id: 'family', label: 'Family, kids around' },
    ],
  },
  {
    id: 'era',
    prompt: 'How new do you want it?',
    options: [
      { id: 'recent', label: 'Last few years' },
      { id: 'modern', label: 'This century is fine' },
      { id: 'any', label: "Age doesn't matter" },
    ],
  },
  {
    id: 'avoid',
    prompt: "Anything you're not in the mood for?",
    multi: true,
    options: [
      { id: 'scary', label: 'Anything scary' },
      { id: 'heavy', label: 'Anything sad or heavy' },
      { id: 'slow', label: 'Anything slow' },
      { id: 'nothing', label: "Nothing's off limits" },
    ],
  },
];

/** answers[questionId] = optionId, or optionId[] for multi-select questions. */
export type QuizAnswers = Record<string, string | string[]>;

/**
 * Movie-based quiz (Flow 2): "find me one like this".
 *
 * Same hard rule as the main quiz — nothing here may require film knowledge. These ask
 * why they enjoyed something, not how it was made. Shorter than the main quiz because
 * the source film already carries most of the signal.
 */
export const MOVIE_QUIZ: QuizQuestion[] = [
  {
    id: 'liked',
    prompt: 'What did you like most about it?',
    options: [
      { id: 'story', label: 'What happened — the story' },
      { id: 'people', label: 'The people in it' },
      { id: 'feeling', label: 'How it made me feel' },
      { id: 'world', label: 'The world it was set in' },
      { id: 'fun', label: 'It was just good fun' },
    ],
  },
  {
    id: 'left',
    prompt: 'How did it leave you feeling?',
    options: [
      { id: 'buzzing', label: 'Buzzing' },
      { id: 'moved', label: 'Moved' },
      { id: 'thoughtful', label: 'Thoughtful' },
      { id: 'satisfied', label: 'Satisfied' },
      { id: 'entertained', label: 'Just entertained' },
    ],
  },
  {
    id: 'closeness',
    prompt: 'Do you want something close to it, or just the same feeling?',
    options: [
      { id: 'close', label: 'Close to it' },
      { id: 'feeling', label: 'Same feeling, different story' },
      { id: 'surprise', label: 'Surprise me' },
    ],
  },
];

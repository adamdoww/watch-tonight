/**
 * Main quiz. Five questions, Adam's own, in the order they are asked.
 *
 * Every one of these was measured in scripts/quiz-lab.ts before it got here, and a sixth
 * was cut for failing: "where does it take you — somewhere real or not" moved the picks
 * to the WRONG movies, filing Lord of the Rings under "could really happen".
 *
 * Two rules the set follows, both Adam's:
 *   - Questions ask what the user WANTS, never what their circumstances are. Who is in
 *     the room and how long they have are facts about the night, not desires. A hard no
 *     covers the first; "nothing long" covers the second, opt-in, for the people it
 *     actually binds.
 *   - No question may require movie knowledge, and nothing about how a movie was made.
 *
 * Order is a deliberate arc: open on the imaginative one, put the constraints in the
 * middle, and end on the risk dial — the last tap before the picks appear is the one
 * that gives the user permission to be surprised.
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

/**
 * Answers that contradict each other. Asking to cry and then ruling out sad leaves the
 * app nothing coherent to return — measured before the block existed, that pairing still
 * served Grave of the Fireflies, the most devastating film in the catalog.
 *
 * Blocked in the UI rather than resolved in the scoring, Adam's call 2026-09-06: whichever
 * side won, the picks would satisfy only half of what was asked. The quiz reuses the
 * dimming it already has for "I'm up for anything".
 *
 * Keyed by want answer -> the hard no's it rules out.
 */
export const CONTRADICTS: Record<string, string[]> = {
  cry: ['sad'],
  scare: ['scary'],
};

export const MAIN_QUIZ: QuizQuestion[] = [
  {
    id: 'want',
    prompt: "What do you want from tonight's movie?",
    options: [
      { id: 'edge', label: 'To put me on the edge of my seat' },
      { id: 'adventure', label: 'To take me on an adventure' },
      { id: 'laugh', label: 'To make me laugh my ass off' },
      { id: 'smile', label: 'To give me a smile' },
      { id: 'cry', label: 'To make me cry' },
      { id: 'scare', label: 'To scare the hell out of me' },
      { id: 'mindblown', label: 'To blow my mind' },
      { id: 'getaway', label: 'To watch someone get away with it' },
      { id: 'love', label: 'To make me fall in love' },
    ],
  },
  {
    id: 'pace',
    prompt: 'What pace would you like?',
    options: [
      { id: 'slow', label: 'Let it take its time' },
      { id: 'steady', label: 'Keep it moving' },
      { id: 'relentless', label: 'Non-stop' },
    ],
  },
  {
    id: 'attention',
    prompt: 'How much would you like to pay attention tonight?',
    options: [
      { id: 'little', label: 'Not much' },
      { id: 'lot', label: "I'm locked in" },
    ],
  },
  {
    id: 'avoid',
    prompt: "Any hard no's tonight?",
    multi: true,
    options: [
      { id: 'scary', label: 'Nothing scary' },
      { id: 'sad', label: 'Nothing sad' },
      { id: 'gory', label: 'Nothing gory' },
      { id: 'long', label: 'Nothing long' },
      // "Old" means before 1990 — Adam's call 2026-09-15, chosen against the catalog rather
      // than by instinct: it penalises 614 of 2,908 movies (21%), leaves the 90s canon
      // intact, and buries the Godfathers, Star Wars and Back to the Future. The threshold
      // itself lives in `OLD` in scoring.ts, not here.
      { id: 'old', label: 'Nothing old' },
      { id: 'animated', label: 'Nothing animated' },
      { id: 'musical', label: 'No musicals' },
      { id: 'anything', label: "I'm up for anything" },
    ],
  },
  {
    // Was "How much of a risk do you want to take?" with three options. Adam cut it to
    // two and reframed it, for three reasons, all correct:
    //   - "Surprise me" and "Show me something I've never heard of" were the same answer.
    //   - "Risk" frames the app's own recommendation as a gamble, in the last question
    //     before the picks appear. Wrong word in the worst place.
    //   - What is left is a FAMILIARITY axis, which maps straight onto movie.fame — so
    //     this question asks about something the catalog actually knows.
    //
    // Both answers are the same length and voice, so neither reads as the cautious
    // option and the other as the reckless one.
    //
    // The question stays in the SECOND person. Every question here asks what the user
    // wants; none of them give the app an "I". An earlier draft was "How do you want me
    // to play this?", which read well against the answers and introduced a narrator that
    // exists nowhere else in the quiz.
    id: 'approach',
    prompt: 'What kind of pick do you want tonight?',
    options: [
      { id: 'safe', label: 'Play it safe' },
      { id: 'surprise', label: 'Surprise me' },
    ],
  },
];

/** Ticking this clears every other hard no, and vice versa. */
export const AVOID_NONE = 'anything';

/** "Nothing long" in minutes. Adam's number. Touches 2.9% of the pool by design. */
export const LONG_MINUTES = 150;

/** answers[questionId] = optionId, or optionId[] for multi-select questions. */
export type QuizAnswers = Record<string, string | string[]>;

/**
 * Movie-based quiz (Flow 2): "find me one like this".
 *
 * Same hard rule as the main quiz — nothing here may require movie knowledge. These ask
 * why they enjoyed something, not how it was made. Shorter than the main quiz because
 * the source movie already carries most of the signal.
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

import { ConversationGovernor } from "./conversationGovernor";
import { createDefaultMentorRuntime } from "./mentorRuntimeService";
import { ResponseModeResolver } from "./responseModeResolver";
import { SAMA_FORBIDDEN_PATTERNS } from "./samaSpeechStyle";

export interface StyleEvalCliOptions {
  realModel: boolean;
}

export interface StyleEvalCase {
  name: string;
  userMessage: string;
  sampleResponse: string;
}

export interface StyleEvalResult {
  caseName: string;
  responseMode: string;
  governorPass: boolean;
  issues: string[];
  lowercaseRatio: number;
  bulletCount: number;
  questionCount: number;
  forbiddenPhraseCount: number;
  menuPatternCount: number;
  averageLength: number;
  responsePreview: string;
}

const STYLE_EVAL_CASES: StyleEvalCase[] = [
  {
    name: "intro",
    userMessage: "i'm Khetesh Akoliya building Cosmic Q. it's shot at solving learning of humanity for the age of intelligence.",
    sampleResponse: [
      "got it, Khetesh. Cosmic Q is aiming at the learning layer for the age of intelligence.",
      "",
      "that’s a big frame. before we make it tactical, i want to understand the root pain you’ve seen.",
      "",
      "what learning problem have you seen so often that you can’t unsee it?"
    ].join("\n")
  },
  {
    name: "founder-background",
    userMessage: "i'm building in education for last 5 yrs. i built Edutor App for 5 yrs. building from Palanpur, Gujarat. we're 6 people team.",
    sampleResponse: [
      "that’s real signal. 5 years inside edtech means you’re not coming at this from theory.",
      "",
      "building from Palanpur with a 6-person team is interesting too. it probably forces more clarity and less theater.",
      "",
      "what did Edutor teach you that most people outside education still don’t understand?"
    ].join("\n")
  },
  {
    name: "one-question",
    userMessage: "fk. ask me one question at a time",
    sampleResponse: "fair. i’ll slow down.\n\nwhat’s the one product problem you want to solve first?"
  },
  {
    name: "hiring",
    userMessage: "tell me what you think about hiring great people. what should i care about it? how to do it",
    sampleResponse: [
      "great hiring is one of the few founder jobs you can’t delegate early.",
      "",
      "early people don’t just do work. they set the default speed, taste, honesty, and ambition of the company.",
      "",
      "i’d care less about resume and more about slope, ownership, and judgment. you want someone who can take an ambiguous problem and move it forward without being managed.",
      "",
      "the practical way is simple: hire only for a painful bottleneck, define the 90-day outcome, work with them on a real problem, and backchannel hard.",
      "",
      "what role are you thinking about hiring first?"
    ].join("\n")
  },
  {
    name: "ambition",
    userMessage: "tell me what you think about ambition",
    sampleResponse: [
      "ambition matters because it changes the quality of your decisions.",
      "",
      "i don’t think ambition is just wanting something big. it’s being willing to let the size of the goal force you to become more honest, faster, and less attached to comfort.",
      "",
      "the hard part is separating real ambition from vague grandiosity. real ambition creates pressure to learn from reality.",
      "",
      "do you want the deeper version?"
    ].join("\n")
  }
];

export function parseStyleEvalArgs(args: string[]): StyleEvalCliOptions {
  const options: StyleEvalCliOptions = { realModel: false };

  for (const arg of args) {
    if (arg === "--real-model") {
      options.realModel = true;
      continue;
    }

    throw new Error(`Unknown argument "${arg}".`);
  }

  return options;
}

export async function runStyleEval(args: string[]): Promise<string> {
  const options = parseStyleEvalArgs(args);
  const results = options.realModel
    ? await runRealModelStyleEval()
    : runSampleStyleEval();

  return formatStyleEvalResults(results);
}

export function runSampleStyleEval(): StyleEvalResult[] {
  const resolver = new ResponseModeResolver();
  const governor = new ConversationGovernor();

  return STYLE_EVAL_CASES.map((testCase) => {
    const mode = resolver.resolve(testCase.userMessage).response_mode;
    const evaluation = governor.evaluate({
      userMessage: testCase.userMessage,
      response: testCase.sampleResponse,
      responseMode: mode
    });

    return buildStyleEvalResult(testCase.name, mode, testCase.sampleResponse, evaluation.issues, evaluation.pass);
  });
}

async function runRealModelStyleEval(): Promise<StyleEvalResult[]> {
  const runtime = createDefaultMentorRuntime();
  const resolver = new ResponseModeResolver();
  const governor = new ConversationGovernor();
  const results: StyleEvalResult[] = [];

  for (const testCase of STYLE_EVAL_CASES) {
    const response = await runtime.handleUserMessage({
      message: testCase.userMessage,
      debug: true,
      memoryWriteback: false
    });
    const mode = resolver.resolve(testCase.userMessage).response_mode;
    const evaluation = governor.evaluate({
      userMessage: testCase.userMessage,
      response: response.response,
      responseMode: mode
    });

    results.push(buildStyleEvalResult(testCase.name, mode, response.response, evaluation.issues, evaluation.pass));
  }

  return results;
}

function buildStyleEvalResult(
  caseName: string,
  responseMode: string,
  response: string,
  issues: string[],
  governorPass: boolean
): StyleEvalResult {
  return {
    caseName,
    responseMode,
    governorPass,
    issues,
    lowercaseRatio: calculateLowercaseRatio(response),
    bulletCount: (response.match(/^\s*[-*]\s+/gmu) ?? []).length,
    questionCount: (response.match(/\?/gu) ?? []).length,
    forbiddenPhraseCount: SAMA_FORBIDDEN_PATTERNS.filter((pattern) => pattern.test(response)).length,
    menuPatternCount: /\b\w+\s*\|\s*\w+\b/u.test(response) ? 1 : 0,
    averageLength: Math.round(response.trim().split(/\s+/u).filter(Boolean).length),
    responsePreview: response.replace(/\s+/gu, " ").trim().slice(0, 180)
  };
}

function calculateLowercaseRatio(response: string): number {
  const words = response.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [];
  const relevant = words.filter((word) => word.length > 1 && !/^[A-Z0-9-]+$/u.test(word));

  if (relevant.length === 0) {
    return 1;
  }

  return relevant.filter((word) => word[0] === word[0]?.toLocaleLowerCase()).length / relevant.length;
}

export function formatStyleEvalResults(results: StyleEvalResult[]): string {
  const passed = results.filter((result) => result.governorPass).length;
  const lines = [
    "Sama style eval",
    `Cases: ${results.length}`,
    `Passed: ${passed}`,
    `Failed: ${results.length - passed}`,
    ""
  ];

  for (const result of results) {
    lines.push(
      `${result.governorPass ? "PASS" : "FAIL"} ${result.caseName} (${result.responseMode})`,
      `  lowercase_ratio=${result.lowercaseRatio.toFixed(2)} bullets=${result.bulletCount} questions=${result.questionCount} forbidden=${result.forbiddenPhraseCount} menus=${result.menuPatternCount} words=${result.averageLength}`,
      `  issues=${result.issues.join("; ") || "none"}`,
      `  preview=${result.responsePreview}`,
      ""
    );
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  try {
    const output = await runStyleEval(process.argv.slice(2));
    console.log(output);
  } catch (error) {
    console.log("Usage: npm run style:eval [-- --real-model]");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}

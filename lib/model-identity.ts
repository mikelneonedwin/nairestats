const MODEL_LABS: readonly [RegExp, string][] = [
  [/^claude-/, "Anthropic"],
  [/^(?:gpt-|codex-)/, "OpenAI"],
  [/^(?:gemini-|gemma-?)/, "Google"],
  [/^deepseek-/, "DeepSeek"],
  [/^glm-/, "Z.ai"],
  [/^qwen/, "Alibaba"],
  [/^minimax-/, "MiniMax"],
  [/^kimi-/, "Moonshot AI"],
  [/^nemotron-/, "NVIDIA"],
  [/^mimo-/, "Xiaomi"],
  [/^(?:muse-|llama-|crouton-alpha$)/, "Meta"],
  [/^ling-/, "Inclusion AI"],
  [/^(?:mistral|codestral|devstral|ministral|pixtral)-/, "Mistral AI"],
  [/^(?:command|aya|north-)/, "Cohere"],
  [/^(?:phi-|mai-)/, "Microsoft"],
  [/^grok-/, "xAI"],
  [/^sonar-/, "Perplexity"],
  [/^nova-/, "Amazon"],
  [/^jamba-/, "AI21 Labs"],
  [/^ernie-/, "Baidu"],
  [/^step-/, "StepFun"],
  [/^internlm-/, "Shanghai AI Lab"],
  [/^swe-/, "Cognition"],
  [/^inkling-/, "Thinking Machines"],
  [/^flint-/, "Recursive"],
  [/^hy\d/, "Tencent"],
  [/^space-bunny$/, "MiniMax"],
  [/^kilo-/, "Kilo"],
  [/^subq-/, "Subquadratic"],
];

const PROVIDER_PREFIX_LABS: readonly [RegExp, string][] = [
  [/^reflection\//, "Reflection AI"],
  [/^(?:(?:global|us)\.moonshotai\.|moonshotai\/)/, "Moonshot AI"],
  [/^z-ai\//, "Z.ai"],
  [/^(?:alibaba|qwen)\//, "Alibaba"],
  [/^minimaxai\//, "MiniMax"],
  [/^nvidia\//, "NVIDIA"],
  [/^baidu\//, "Baidu"],
  [/^kilo\//, "Kilo"],
  [/^subquadratic\//, "Subquadratic"],
];

const MODEL_ALIASES = new Map([
  ["gemini-3-flash-a", "gemini-3-flash-preview"],
  ["gemini-4-argon-s", "gemini-4-argon"],
  ["gemini-3.8-flash-k", "gemini-3.8-flash"],
  ["gemini-3-8-flash-k", "gemini-3.8-flash"],
  ["gemini-3.8-flash-h", "gemini-3.8-flash"],
  ["gemini-3-8-flash-h", "gemini-3.8-flash"],
  ["gemini-3.8-flash-q", "gemini-3.8-flash"],
  ["gemini-3-8-flash-q", "gemini-3.8-flash"],
]);

const ACRONYMS = new Map([
  ["api", "API"],
  ["b", "B"],
  ["codex", "Codex"],
  ["deepseek", "DeepSeek"],
  ["flash", "Flash"],
  ["glm", "GLM"],
  ["gpt", "GPT"],
  ["it", "IT"],
  ["kimi", "Kimi"],
  ["llama", "Llama"],
  ["mai", "MAI"],
  ["mini", "Mini"],
  ["minimax", "MiniMax"],
  ["nemotron", "Nemotron"],
  ["opus", "Opus"],
  ["oss", "OSS"],
  ["pro", "Pro"],
  ["qwen", "Qwen"],
  ["sonnet", "Sonnet"],
  ["super", "Super"],
  ["swe", "SWE"],
  ["vl", "VL"],
]);

export function normalizeModelId(model: string): string {
  let id = model
    .trim()
    .toLowerCase()
    .replace(/\s*\((?:high|medium|low|thinking)\)\s*$/, "")
    .replace(/\s+/g, "-")
    .replace(/^~/, "")
    .replace(/^(?:global|us)\./, "");

  // Some harnesses nest routing prefixes, so strip them repeatedly.
  const routingPrefix =
    /^(?:antigravity-|anthropic\/|nvidia_nim\/|nvidia-nim\/|deepseek\/|nvidia\/|alibaba\/|minimaxai\/|minimax\/|qwen\/|z-ai\/|cline-free\/|reflection\/|moonshotai(?:\.|\/)|baidu\/|subquadratic\/)/;
  let stripped = id.replace(routingPrefix, "");
  while (stripped !== id) {
    id = stripped;
    stripped = id.replace(routingPrefix, "");
  }

  id = id
    .replace(/^gemini-(\d+)p(\d+)-/, "gemini-$1.$2-")
    .replace(/:free$/, "")
    .replace(/-free$/, "")
    .replace(/\/free$/, "");

  if (id.startsWith("claude-")) {
    id = id.replace(/-20\d{6}$/, "").replace(/-(?:thinking|medium|high|low)$/, "");
  }

  if (id.startsWith("gemini-")) {
    id = id.replace(/(?:-(?:control|tiered|trial|exp-[a-z]|h|k|n|q|low|medium|high))+$/, "");
  }

  if (id.startsWith("gpt-oss-") || id.startsWith("swe-")) {
    id = id.replace(/-(?:thinking|medium|high|low|slow)$/, "");
  }

  if (id.startsWith("muse-")) {
    id = id.replace(/-contributor$/, "");
  }

  id = id.replace(/(\d)-(\d)(?=-|$)/g, "$1.$2");
  return MODEL_ALIASES.get(id) ?? id;
}

function titleWords(value: string): string {
  return value
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => {
      const acronym = ACRONYMS.get(word);
      if (acronym) return acronym;
      if (/^\d+[a-z]+$/i.test(word)) {
        return word.replace(/[a-z]+$/i, (suffix) => suffix.toUpperCase());
      }
      if (/^[a-z]\d+(?:\.\d+)?[a-z]*$/i.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export function modelDisplayName(id: string): string {
  let match = id.match(/^claude-(opus|sonnet|haiku)-(\d+(?:\.\d+)?)$/);
  if (match) return `Claude ${titleWords(match[1]!)} ${match[2]}`;

  match = id.match(/^claude-(\d+\.\d+)-(.+)$/);
  if (match) return `Claude ${match[1]} ${titleWords(match[2]!)}`;

  match = id.match(/^gemini-(\d+(?:\.\d+)?)-(.+)$/);
  if (match) return `Gemini ${match[1]} ${titleWords(match[2]!)}`;

  match = id.match(/^gpt-oss-(.+)$/);
  if (match) return `GPT-OSS ${titleWords(match[1]!)}`;

  match = id.match(/^gpt-(\d+(?:\.\d+)?)$/);
  if (match) return `GPT-${match[1]}`;

  match = id.match(/^gpt-(\d+(?:\.\d+)?)-(.+)$/);
  if (match) return `GPT-${match[1]} ${titleWords(match[2]!)}`;

  match = id.match(/^deepseek-v?(\d+(?:\.\d+)?)-(.+)$/);
  if (match) return `DeepSeek V${match[1]} ${titleWords(match[2]!)}`;

  match = id.match(/^deepseek-(.+)$/);
  if (match) return `DeepSeek ${titleWords(match[1]!)}`;

  match = id.match(/^glm-(\d+(?:\.\d+)?)$/);
  if (match) return `GLM-${match[1]}`;

  match = id.match(/^glm-(\d+(?:\.\d+)?)-(.+)$/);
  if (match) return `GLM-${match[1]} ${titleWords(match[2]!)}`;

  match = id.match(/^qwen(\d+(?:\.\d+)?)-(.+)$/);
  if (match) return `Qwen ${match[1]} ${titleWords(match[2]!)}`;

  match = id.match(/^minimax-m(\d+(?:\.\d+)?)(?:-(.*))?$/);
  if (match) {
    const suffix = match[2] ? ` ${titleWords(match[2])}` : "";
    return `MiniMax M${match[1]}${suffix}`;
  }

  match = id.match(/^gemma-?(\d+)(?:-(.*))?$/);
  if (match) {
    const suffix = match[2] ? ` ${titleWords(match[2])}` : "";
    return `Gemma ${match[1]}${suffix}`;
  }

  match = id.match(/^nemotron-(\d+(?:\.\d+)?)-(.+)$/);
  if (match) return `Nemotron ${match[1]} ${titleWords(match[2]!)}`;

  return titleWords(id.replace(/[/:]+/g, "-"));
}

export function modelLab(id: string, rawModel: string): string {
  const raw = rawModel.trim().toLowerCase();
  return (
    MODEL_LABS.find(([pattern]) => pattern.test(id))?.[1] ??
    PROVIDER_PREFIX_LABS.find(([pattern]) => pattern.test(raw))?.[1] ??
    "Unattributed"
  );
}

export type OriginRegion = "American" | "Chinese" | "Other";
export type ModelWeightType = "Open Weight" | "Closed Weight";

export function labOriginRegion(lab: string): OriginRegion {
  switch (lab) {
    case "Anthropic":
    case "OpenAI":
    case "Google":
    case "Meta":
    case "NVIDIA":
    case "Microsoft":
    case "xAI":
    case "Amazon":
    case "Perplexity":
    case "Reflection AI":
    case "Subquadratic":
      return "American";
    case "DeepSeek":
    case "Alibaba":
    case "Z.ai":
    case "MiniMax":
    case "Moonshot AI":
    case "Xiaomi":
    case "Inclusion AI":
    case "Baidu":
    case "StepFun":
    case "Shanghai AI Lab":
      return "Chinese";
    default:
      return "Other";
  }
}

export function isModelOpenWeight(id: string): boolean {
  if (
    id.startsWith("gemma") ||
    id.startsWith("llama") ||
    id.startsWith("qwen") ||
    id.startsWith("deepseek") ||
    id.startsWith("glm") ||
    id.startsWith("nemotron") ||
    id.startsWith("gpt-oss") ||
    id.startsWith("mistral") ||
    id.startsWith("codestral") ||
    id.startsWith("phi-")
  ) {
    return true;
  }
  return false;
}

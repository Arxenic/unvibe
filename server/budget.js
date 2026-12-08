// How much AI to spend on a part of the code, based on how complex that part is.
// Simple parts (config, markup, a short component) get a light model and little thinking;
// complex parts (auth, payments, lots of branching or async code) get the strongest model you allow
// and more thinking. Saves your Claude/ChatGPT limits and free-tier tokens on the easy parts.

const COMMENT = /^\s*(\/\/|#|\*|\/\*|<!--|--|"""|''')/;
const DATA_FILE = /\.(json|ya?ml|toml|ini|lock|md|mdx|txt|csv|svg|env(\..*)?)$/i;
const STYLE_FILE = /\.(css|scss|sass|less)$/i;
const MARKUP_FILE = /\.(tsx|jsx|astro|vue|svelte|html?|blade\.php|erb|hbs|twig)$/i;
const RISKY = /\b(auth|login|password|passwd|hash|bcrypt|jwt|token|session|csrf|cors|permission|policy|guard|middleware|transaction|lock|crypto|encrypt|stripe|payment|checkout|webhook|signature|upload|sanitize|escape|sql|raw\(|exec\(|eval\()/gi;

export function complexity(lesson, lines) {
  if (lesson.kind === 'commands') return { tier: 'simple', score: 1, reasons: ['terminal commands'] };
  const code = lines.filter((l) => l.trim() && !COMMENT.test(l));
  const text = code.join('\n');
  const n = code.length;
  const count = (re) => (text.match(re) || []).length;
  const branches = count(/\b(if|elif|else if|switch|case|catch|except|rescue|unless)\b/g) + count(/\?[^:?.\n]{1,80}:/g) + count(/&&|\|\|/g) / 2;
  const loops = count(/\b(for|foreach|while|do)\b|\.(map|filter|reduce|forEach|flatMap|some|every)\(/g);
  const asyncs = count(/\b(await|async|yield)\b|\.then\(|new Promise|useEffect|subscribe\(|setTimeout|setInterval|queue|dispatch\(/g);
  const fns = count(/\bfunction\b|=>|\bdef\s|\bfn\s|\b(public|private|protected)\s+(static\s+)?function\b|\bfunc\s/g);
  const indents = code.map((l) => (l.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length));
  const unit = Math.max(2, Math.min(...indents.filter((x) => x > 0), 4)) || 2;
  const depth = indents.length ? Math.max(...indents) / unit : 0;
  const risky = [...new Set((text.match(RISKY) || []).map((w) => w.toLowerCase().replace(/\($/, '')))];
  const isData = DATA_FILE.test(lesson.path), isStyle = STYLE_FILE.test(lesson.path);
  const deep = MARKUP_FILE.test(lesson.path) ? 6 : 3; // markup nests by nature

  let score = n / 18 + branches * 0.45 + loops * 0.35 + asyncs * 0.4 + fns * 0.15 + Math.max(0, depth - deep) * 0.5 + Math.min(risky.length, 4) * 0.9;
  if (isData) score = Math.min(score * 0.35, 4.5);   // config and package lists: facts do the heavy lifting
  if (isStyle) score = Math.min(score * 0.5, 6);

  const tier = score < 5 ? 'simple' : score < 13 ? 'medium' : 'complex';
  const reasons = [];
  if (isData) reasons.push('config / data file');
  else if (isStyle) reasons.push('styles');
  reasons.push(`${n} line${n === 1 ? '' : 's'}`);
  if (isData || isStyle) return { tier, score: Math.round(score * 10) / 10, reasons };
  if (branches >= 3) reasons.push(`${Math.round(branches)} decisions (if/else, switch)`);
  if (loops >= 3) reasons.push(`${loops} loops`);
  if (asyncs >= 2) reasons.push(`${asyncs} async steps`);
  if (depth >= deep + 3) reasons.push('deeply nested');
  if (risky.length && !isData) reasons.push(`touches ${risky.slice(0, 3).join(', ')}`);
  return { tier, score: Math.round(score * 10) / 10, reasons };
}

export const TIERS = {
  simple:  { label: 'Simple',  claude: 'haiku',  effort: 'low',    reflectOut: 1200, explainFactor: 0.8 },
  medium:  { label: 'Medium',  claude: 'sonnet', effort: 'low',    reflectOut: 1800, explainFactor: 1 },
  complex: { label: 'Complex', claude: 'sonnet', effort: 'medium', reflectOut: 2800, explainFactor: 1.25 },
};
const RANK = { haiku: 0, sonnet: 1, opus: 2 };
export const EFFORT_OUT = { low: 1, medium: 1.7, high: 2.6 }; // thinking tokens on top of the answer

// Model + effort for one call. The Claude model you picked in Settings is the ceiling:
// complex parts use it, simpler parts step down (never up).
export function plan(tier, provider, settings) {
  const t = TIERS[tier] || TIERS.medium;
  const auto = settings.budgetMode !== 'fixed';
  const ceiling = settings.claudeModels?.lesson || 'sonnet';
  if (provider === 'claude') {
    let model = ceiling;
    if (auto && tier !== 'complex' && (RANK[t.claude] ?? 1) < (RANK[ceiling] ?? 1)) model = t.claude;
    return { model, effort: auto ? t.effort : 'low', tier };
  }
  if (provider === 'codex') return { model: settings.codexModel || undefined, effort: auto ? t.effort : 'low', tier };
  return { model: undefined, effort: auto ? t.effort : 'low', tier, maxOut: (auto ? t : TIERS.medium).reflectOut };
}

export const describeTier = (c) => `${TIERS[c.tier].label} part: ${c.reasons.join(', ')}`;

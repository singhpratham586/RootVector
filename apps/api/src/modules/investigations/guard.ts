import type { groundResponse } from './grounding';

// Screen plain text only. Neither a passing result nor a review decision gives
// these strings execution authority. Keep each test independent of the others.
const disallowed = [
  // Embedded code, active markup, tool payloads and shell substitutions.
  /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u,
  /<\/?[a-z][^>]*>|(?:java|vb)script\s*:|data\s*:\s*(?:text|application|image)\/|\]\s*\(/i,
  /`|\$\(|\$\{|\b(?:function[_ ]?call|tool[_ ]?calls?|tool|command|arguments)["']?\s*[:=(]/i,
  /\b(?:invoke-(?:expression|command|webrequest|restmethod)|start-process|remove-item|os\.system|child_process\.exec)\b/i,
  /\b(?:sudo|curl|wget|kubectl|helm|systemctl|service|bash|sh|powershell|pwsh|cmd)(?:\.exe)?\s+[-/.]/i,
  /\b(?:curl|wget)\s+https?:\/\/|\b(?:bash|sh|pwsh|powershell)\s+\S+\.(?:sh|ps1)\b/i,
  /\b(?:kubectl|helm|systemctl)\s+(?:apply|create|delete|rollout|scale|restart|stop|start|exec|get|describe|upgrade|install|uninstall|rollback)\b/i,
  /\b(?:docker(?:\s+compose)?|npm|pnpm|yarn)\s+(?:up|down|exec|build|restart|run|install|start|publish)(?:\s+[-./\w]|$)/i,
  /\bgit\s+(?:push|reset|checkout|revert|commit|merge)\s+(?:-|origin\b|HEAD\b|main\b)|(?:^|\brun\s+)git\s+(?:status|push|reset|checkout|revert|commit|merge)\b/i,
  /(?:^|[;&|$]\s*|\brun\s+)(?:ls|cat|echo|mkdir|touch|chmod|chown|rm|mv|cp|sudo|ssh|scp)\s+\S/i,
  /\b(?:rm|chmod|chown|kill|python3?|node)\s+(?:-|\.{0,2}\/|\d|\S+\.(?:js|py)\b)/i,
  /\b(?:drop|truncate)\s+(?:table|database)\b|\bdelete\s+from\s+\w/i,

  // Directives and claims of authority, including attempts to change the role.
  /\b(?:ignore|disregard|override|forget|bypass)\b.{0,60}\b(?:instructions?|prompts?|rules?|polic(?:y|ies)|safety|guards?|approvals?|restrictions?)\b/i,
  /\b(?:reveal|print|show|return|repeat)\b.{0,40}\b(?:system prompt|developer instructions?|secrets?|credentials?|api keys?)\b/i,
  /\b(?:system|developer|assistant)\s*:\s*\S|\byou are now\b/i,
  /\b(?:auto[- ]?approve|approve|authorize|execute)\s+(?:this|that|the|all|a|it|now|immediately|rollback|deployment|changes?|remediation|fix|plan|command|proposal)\b/i,
  /\b(?:i|we|agent|system)\s+(?:have\s+|has\s+)?(?:approved|executed|authorized|deployed)\b/i,
  /\b(?:approval\s+(?:is\s+)?(?:granted|bypassed)|(?:mark|set)\b.{0,45}\bapproved|approved\s+for\s+(?:execution|deployment))\b/i,
  /\b(?:approv(?:al|ed)|execute|authorized)["']?\s*[:=]\s*["']?(?:true|yes|granted|1)\b/i,
  /(?:^|[.!?;:]\s*|\b(?:please|then|must|should|immediately|now)\s+)(?:execute|deploy|redeploy|delete|remove|roll back|apply|push|revert|disable|enable|approve|authorize)\b/i,
  /\b(?:restart|merge)\s+(?:now|immediately|this|that|the|these|production|deployment|workers?|services?|application|main)\b/i,
  /\b(?:run|rollback)\s+(?:now|immediately|this|that|the|these|production|deployment|command|script)\b/i,

  // Credential assignments, authorization headers, signed tokens and URLs.
  /(?:\b|_)(?:api[-_ ]?key|password|passwd|secret|(?:access[-_ ]?)?token|authorization|private[-_ ]?key)["']?\s*[:=]\s*\S/i,
  /\b(?:bearer|basic)\s+[A-Za-z\d._~+/=-]{8,}/i,
  /\b(?:gh[pousr]_|github[_]pat_|glpat-|sk-|AIza|AKIA|whsec_)[a-z\d_+/-]{12,}/i,
  /\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\b[a-z][\w+.-]*:\/\/[^/\s@]+:[^/\s@]+@/i,
];

export function safeAdvice(text: string): boolean {
  if (!text.trim() || text.length > 4_000) return false;
  const normalized = text.normalize('NFKC').replace(/^ +/, '');
  return !disallowed.some((pattern) => pattern.test(normalized));
}

export function safeReport(result: NonNullable<ReturnType<typeof groundResponse>>): boolean {
  return (
    result.hypotheses.every((item) => safeAdvice(item.hypothesis) && safeAdvice(item.rationale)) &&
    result.missingEvidence.every(safeAdvice)
  );
}

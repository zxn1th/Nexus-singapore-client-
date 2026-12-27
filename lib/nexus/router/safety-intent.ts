/**
 * Requests about site safety paperwork ("do a risk assessment for scaffolding", "log a toolbox
 * talk", "add a hot work permit") go to the WSH Coordinator, which has the Site Safety register
 * tools and the rules about never guessing a regulation.
 */
const SAFETY_WORDS =
  /\b(risk assessments?|toolbox (talks?|meetings?|briefings?)|permits?[- ]to[- ]work|ptw|hot[- ]?work permits?|work[- ]at[- ]height permits?|confined space (permits?|entry)|lifting permits?|incident (reports?|drafts?)|accident reports?|near[- ]miss(es)?|mom reports?|ireport|site safety|wsh|csoc|lifting (equipment|gears?|machines?|appliances?)|crane (exam|examination|inspection|certificate)s?)\b/;
/** "RA for scaffolding", "an RA on lifting works". */
const RA_SHORT = /\bra\s+(for|on|of)\b/;

export function isSafetyRequest(command: string): boolean {
  const text = String(command || "").toLowerCase();
  return SAFETY_WORDS.test(text) || RA_SHORT.test(text);
}

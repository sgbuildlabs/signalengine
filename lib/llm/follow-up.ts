/** Rule-based follow-up parsing for the interrogation bar. Browser-safe: no SDK, no I/O. */
import type { BusinessQuestion, HorizonDays, Mission, SourceGroup, TargetType } from '@/lib/types/contracts';
import { parseHorizon, stripTime } from './horizon';
import { cleanIntentText, questionFromPhrase } from './intent-rules';
import { extractTarget } from './target';

export type FollowUp =
  | { kind: 'exclude' | 'only'; groups: SourceGroup[] }
  | { kind: 'horizon'; horizon_days: HorizonDays }
  /** target_type is absent when the name alone does not say what it is. */
  | { kind: 'compare'; target: string; target_type?: TargetType }
  | { kind: 'compare_question'; question: BusinessQuestion }
  | { kind: 'why' }
  | { kind: 'would_change' }
  | { kind: 'what_changed' }
  | { kind: 'reset' }
  | { kind: 'unknown' };

/** Everyday words in this trade ("they may not renew the contract"), so alone they count only in a plain list of sources. */
const bare = (word: string) =>
  `(?<=(?:^|,|\\b(?:ignore|ignoring|exclude|excluding|without|remove|leave out|except(?: for)?|only|just|and|or))\\s*(?:the )?)${word}(?=\\s*(?:$|[.,!?]|(?:and|or|only|alone|too|please)\\b))`;
// Order matters: "hacker news" is community, not news, and "interest rates" is macro, not demand.
const GROUPS: Array<[SourceGroup, string]> = [
  ['contracts', `(?:us |federal |government )+contracts?(?: awards?| data)?|contracts? (?:awards?|data)|usa ?spending|federal awards?|${bare('contracts')}`],
  ['vendors', `(?:outside )?vendor (?:staffing|data)|visa (?:data|filings?)|h-?1b|staffing (?:data|filings?)|${bare('vendors')}`],
  ['sector', `(?:sector|industry) (?:conditions?|data|survey)|census(?: data| survey)?|labor statistics|${bare('sector')}`],
  ['community', 'talent (?:and|&) community|hacker ?news|hn|reddit|forums?(?: discussions?)?|community|communities|social(?: media)?|developer chatter|talent|hiring'],
  ['macro', 'macro(?:economics?|economic)?(?: data)?|econom(?:y|ics?)(?: backdrop| data)?|interest rates|fred|fed data'],
  ['regulation', 'regulat(?:ion|ions|ory|ors?)(?: news| activity)?|federal register|compliance'],
  ['filings', '(?:company |sec |annual )?filings?|edgar|sec|10-?ks?|8-?ks?|annual reports?|financials|earnings'],
  ['news', 'news(?: coverage| articles?| volume| tone)?|press(?: coverage)?|media(?: coverage)?|coverage|headlines?|articles?|gdelt'],
  ['demand', '(?:public )?attention|demand|wikipedia|wikimedia|page ?views?|search interest'],
  ['innovation', 'innovation(?: activity)?|github|open[- ]source|patents?'],
];
const EXCLUDE = "ignor(?:e|ing)|exclud(?:e|ing)|without|drop(?:ping)?|remov(?:e|ing)|skip(?:ping)?|leav(?:e|ing) out|tak(?:e|ing) out|take away|minus|discount|disregard|except(?: for)?|hide|turn off|switch off|get rid of|forget(?: about)?|other than|apart from|omit|mute|(?:don'?t|do not) (?:use|count|include|trust|consider|look at)|no|not|but not|cut|strip out|exclude";
const ONLY = '(?:nothing|anything) but|only|just|solely|purely|exclusively|focus(?: only| just)? on|limit(?: it| this)? to|filter(?: it| this)? (?:to|by|on)|stick to|alone|on its own|show(?: me)?';
const TOKENS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?<negated>(?:don'?t|do not|not) (?:ignore|exclude|drop|remove|skip|just|only|hide|forget))|(?<only>${ONLY})|(?<exclude>${EXCLUDE})|${GROUPS.map(([g, re]) => `(?<${g}>${re})`).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

/** Each source mention belongs to the instruction in front of it; "only" may also trail ("filings only"). */
function parseSources(text: string): FollowUp | null {
  const only = new Set<SourceGroup>();
  const exclude = new Set<SourceGroup>();
  let loose: SourceGroup[] = [];
  let mode: Set<SourceGroup> | null = null;
  let modeUsed = false;
  // "Everything except news", "all but filings".
  const s = text.replace(/\b(?:everything|all|all sources)(?: else)? but\b/gi, 'except');
  for (const m of s.matchAll(TOKENS)) {
    const g = m.groups!;
    if (g.negated) return null;
    if (g.only || g.exclude) {
      if (/^(?:alone|on its own|only)$/i.test(m[0]) && loose.length) {
        loose.forEach((x) => only.add(x));
        loose = [];
        mode = null;
      } else if (/^(?:alone|on its own)$/i.test(m[0]) || (/^only$/i.test(m[0]) && modeUsed && mode === only)) {
        // Already covered by an earlier "just" or "only".
      } else {
        mode = g.only ? only : exclude;
        modeUsed = false;
      }
      continue;
    }
    const group = GROUPS.find(([name]) => g[name])![0];
    if (mode) { mode.add(group); modeUsed = true; } else loose.push(group);
  }
  const order = (set: Set<SourceGroup>) => GROUPS.map(([g]) => g).filter((g) => set.has(g));
  if (only.size) return { kind: 'only', groups: order(only) };
  if (exclude.size && exclude.size < GROUPS.length) return { kind: 'exclude', groups: order(exclude) };
  return null;
}

const RESET = /\b(?:start (?:over|again|afresh)|reset|clear (?:all|everything|filters?|it|this)|undo|go back|back to (?:the )?(?:original|start|beginning|full|first)|(?:include|use|bring back|show|restore) (?:everything|all(?: (?:the )?(?:sources|evidence))?)(?! (?:but|except|other|apart))|original (?:view|run|readout)|restore)\b/i;
const WOULD_CHANGE = /\b(?:what|which|anything)\b.*\b(?:would|could|might|will)\b.*\b(?:chang(?:e|es)|flip|alter|shift|overturn|reverse|sway|convince|prove|disprove|invalidate|undermine)\b|\bchange (?:your|the|this|that) (?:mind|view|conclusion|picture|answer|readout|verdict|call)\b|\b(?:prove (?:you|this|it) wrong|if (?:you'?re|you are|this is|it'?s) wrong|disprove|invalidate)\b/i;
const WHAT_CHANGED = /\bwhat(?:'?s| has| is| have| did)?\s+(?:\w+\s+)?(?:changed?|different|new|moved)\b|\bsince (?:the |my )?(?:last|previous|prior)\b|\b(?:last|previous|prior) (?:time|run|readout|check|view)\b|\b(?:any|show|the|see)(?: \w+)? (?:changes|differences?)\b|\b(?:has )?anything (?:changed|new|different)\b|\bdelta\b/i;
const WHY = /^(?:but |so |and |ok |okay |hmm,? )*(?:why|how come|how so|explain|reason(?:s|ing)?)\b|\bwhy\b|\bhow (?:did|do|have) you (?:get|got|arrive|reach|come|know|work|decide|conclude)|\bhow (?:sure|confident|certain)\b|\bwhat(?:'?s| is|'?re| are)? (?:behind|driving|drove|the (?:reason|reasoning|basis|drivers?))|\bwhat makes you\b|\b(?:show|walk me through) (?:me )?(?:your|the) (?:working|work|reasoning|logic|maths?)\b|\bexplain\b/i;

const LEADING = /^(?:(?:it|this|that|them|to|with|and|the|a|an|our|my|against|versus|vs\.?|how about|what about)\s+)+/i;
const NOT_A_NAME = /^(?:it|this|that|them|these|those|others?|another|something|someone|anything|everyone|else|now|then|before|last|previous|prior|average|peers?|similar|same|me|us|you|yours?|two|both|sources?|evidence|run|time|today|you think|you mean)$/i;

function parseComparison(text: string, current: Mission): FollowUp | null {
  const strong = /\b(?:compar(?:e|ed|ing|ison)(?: (?:to|with|against))?|versus|vs\.?|stack(?:s|ed)? up (?:against|to|with)|relative to|side by side with|benchmark(?:ed)?(?: against)?|against)\s+(.+)$/i.exec(text);
  const weak = /^(?:and |ok |okay |now |so )*(?:what about|how about|same for|same (?:thing|question|view) (?:for|on)|(?:now )?(?:do|try|run|check)(?: (?:it|this|that|the same))?(?: (?:for|with|on))?|switch to|swap to|look at(?: it)? (?:through|from|as|for)?|(?:is|are) there|is)\s+(.+)$/i.exec(text);
  const raw = strong?.[1] ?? weak?.[1];
  if (!raw) return null;

  const tail = stripTime(raw).split(',').map((p) => p.trim()).find(Boolean) ?? '';
  const parts = tail.replace(/[?.!]+$/, '').replace(/\s+(?:please|instead|too|as well|now|then|next|also|for me|side by side|forming|building|tightening)$/i, '')
    .split(/\s+(?:with|to|against|vs\.?|versus)\s+/i);
  const same = (s: string) => s.toLowerCase() === current.target.trim().toLowerCase();
  // "Compare growth with risk": the side that is not already on screen is the one being asked for.
  for (const part of [...parts].reverse()) {
    const question = questionFromPhrase(part.replace(LEADING, '').trim());
    if (question && question !== current.business_question) return { kind: 'compare_question', question };
    if (question) return null;
  }

  const names = parts.flatMap((p) => {
    const sides = p.split(/\s+and\s+/i);
    return sides.some(same) || sides.length > 2 ? sides : [p];
  }).map((p) => p.replace(LEADING, '').replace(/^["']|["']$/g, '').trim()).filter((p) => p && !same(p) && !NOT_A_NAME.test(p));
  const candidate = names[names.length - 1];
  if (!candidate) return null;
  const found = extractTarget(candidate);
  // "What about ..." is loose talk unless it clearly names something; "compare with ..." always means a name.
  if (!found || (!strong && !/\p{Lu}|\p{N}/u.test(found.text) && !found.type)) return null;
  return same(found.text) ? null : { kind: 'compare', target: found.text, ...(found.type && { target_type: found.type }) };
}

const STEPS: HorizonDays[] = [30, 90, 180];
function parseHorizonChange(text: string, current: Mission): FollowUp | null {
  const step = (by: number): FollowUp => ({
    kind: 'horizon', horizon_days: STEPS[Math.min(2, Math.max(0, STEPS.indexOf(current.horizon_days) + by))],
  });
  if (/\b(?:longer|zoom out|further (?:out|ahead)|extend (?:it|the (?:horizon|window|view))|wider window)\b/i.test(text)) return step(1);
  if (/\b(?:shorter|zoom in|nearer|sooner|narrow(?:er)? (?:the )?window)\b/i.test(text)) return step(-1);
  const bare = /\b(?:make it|set (?:it )?to|horizon|window|switch to|use|over|try)\s+(?:of |to |is )?(30|90|180)\b(?!\s*%)/i.exec(text) ?? /^\s*(30|90|180)\s*[?.!]?\s*$/.exec(text);
  const days = parseHorizon(text) ?? (bare ? (Number(bare[1]) as HorizonDays) : null);
  return days ? { kind: 'horizon', horizon_days: days } : null;
}

export function parseFollowUp(input: string, current: Mission): FollowUp {
  const text = cleanIntentText(input);
  if (!text) return { kind: 'unknown' };
  if (WOULD_CHANGE.test(text)) return { kind: 'would_change' };
  if (/\bwhat if\b.*\b(?:wrong|mistaken)\b/i.test(text)) return { kind: 'would_change' };
  if (WHAT_CHANGED.test(text)) return { kind: 'what_changed' };
  const sources = parseSources(text);
  if (WHY.test(text) && sources?.kind !== 'exclude') return { kind: 'why' };
  const comparison = /\b(?:compar|versus|vs\b|against|benchmark|stack)/i.test(text) ? parseComparison(text, current) : null;
  if (comparison) return comparison;
  if (RESET.test(text)) return { kind: 'reset' };
  return sources ?? parseHorizonChange(text, current) ?? parseComparison(text, current) ?? { kind: 'unknown' };
}

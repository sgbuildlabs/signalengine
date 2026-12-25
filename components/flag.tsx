import type { SourceGroup } from '@/lib/types/contracts';

/**
 * International maritime signal flags. Each source group flies the flag of its own initial:
 * Filings, News, Economy, Attention, Talent, Regulation, Innovation. K ("I wish to communicate") is the logo.
 */
const B = '#0b46a8', R = '#d3202f', Y = '#ffc917', W = '#ffffff', K = '#14181d';
const art = {
  filings: <><rect width="36" height="28" fill={W} /><path d="M18 1 35 14 18 27 1 14Z" fill={R} /></>,
  news: <><rect width="36" height="28" fill={W} />{[0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3].filter((x) => (x + y) % 2 === 0).map((x) => <rect key={`${x}${y}`} x={x * 9} y={y * 7} width="9" height="7" fill={B} />))}</>,
  macro: <><rect width="36" height="14" fill={B} /><rect y="14" width="36" height="14" fill={R} /></>,
  demand: <><path d="M0 0H18V28H0Z" fill={W} /><path d="M18 0H36L27 14 36 28H18Z" fill={B} /></>,
  community: <><rect width="12" height="28" fill={R} /><rect x="12" width="12" height="28" fill={W} /><rect x="24" width="12" height="28" fill={B} /></>,
  regulation: <><rect width="36" height="28" fill={R} /><path d="M14.5 0h7v10.5H36v7H21.500V28h-7V17.500H0v-7h14.500Z" fill={Y} /></>,
  innovation: <><rect width="36" height="28" fill={Y} /><circle cx="18" cy="14" r="7" fill={K} /></>,
  logo: <><rect width="18" height="28" fill={Y} /><rect x="18" width="18" height="28" fill={B} /></>,
} as const;

const outline = 'M.5.5h35v27H.5Z';
export function Flag({ group, size = 28, missing = false }: { group: SourceGroup | 'logo'; size?: number; missing?: boolean }) {
  return (
    <svg className="flag" width={size} height={(size * 28) / 36} viewBox="0 0 36 28" aria-hidden="true">
      {missing
        ? <path d={outline} fill="none" stroke="currentColor" strokeDasharray="4 3" opacity=".55" />
        : <>{art[group]}<path d={group === 'demand' ? 'M.5.5H35.200L26.500 14 35.200 27.500H.5Z' : outline} fill="none" stroke={K} strokeOpacity=".22" /></>}
    </svg>
  );
}

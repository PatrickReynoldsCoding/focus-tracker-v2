// Plan my week (flag plan-week): the page at #/plan (this week) and #/plan/next. The owner removed its
// panels ("This week" on Today and at the top of the Habits tab) on 2026-11-29 (D72).
import { registerRoute } from '../../core/registry';
import { PlanWeek } from './PlanWeek';

const FLAG = 'plan-week';

registerRoute({ id: 'plan', prefix: '/plan', tab: 'today', feature: FLAG, render: ({ params }) => <PlanWeek key={params[0] ?? 'this'} which={params[0] === 'next' ? 'next' : 'this'} /> });

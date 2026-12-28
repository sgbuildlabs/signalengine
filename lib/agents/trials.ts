import { type Agent, AgentIssue } from './shared';

export const trials: Agent = async () => { throw new AgentIssue('not_applicable', 'not built yet'); };

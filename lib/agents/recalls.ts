import { type Agent, AgentIssue } from './shared';

export const fda: Agent = async () => { throw new AgentIssue('not_applicable', 'not built yet'); };
export const cpsc: Agent = async () => { throw new AgentIssue('not_applicable', 'not built yet'); };
export const nhtsa: Agent = async () => { throw new AgentIssue('not_applicable', 'not built yet'); };

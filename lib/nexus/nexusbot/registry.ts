import { NexusBotAgentContract, NexusBotTeamContract } from "./types";

export class NexusBotRegistry {
  private agents = new Map<string, NexusBotAgentContract>();
  private teams = new Map<string, NexusBotTeamContract>();

  register(agent: NexusBotAgentContract): void {
    if (this.agents.has(agent.id)) {
      console.warn(`[NexusBot Registry] Overwriting existing agent registration: ${agent.id}`);
    }
    this.agents.set(agent.id, agent);
  }

  registerTeam(team: NexusBotTeamContract): void {
    if (this.teams.has(team.id)) {
      console.warn(`[NexusBot Registry] Overwriting existing team registration: ${team.id}`);
    }
    this.teams.set(team.id, team);
  }

  get(id: string): NexusBotAgentContract | undefined {
    return (
      this.agents.get(id) ||
      (id.includes("social")
        ? this.agents.get("nexus-social-media") || this.agents.get("social_media")
        : undefined)
    );
  }

  getTeam(id: string): NexusBotTeamContract | undefined {
    return this.teams.get(id);
  }

  has(id: string): boolean {
    if (this.agents.has(id)) return true;
    if (id.includes("social")) {
      return this.agents.has("nexus-social-media") || this.agents.has("social_media");
    }
    return false;
  }

  listAgents(category?: string): NexusBotAgentContract[] {
    const list = Array.from(this.agents.values());
    if (!category) return list;
    return list.filter((a) => a.category === category);
  }

  listTeams(): NexusBotTeamContract[] {
    return Array.from(this.teams.values());
  }

  size(): number {
    return this.agents.size;
  }

  teamsSize(): number {
    return this.teams.size;
  }

  /**
   * Search for agents matching prompt query keywords, categories, or capabilities
   */
  search(query: string, limit = 5): NexusBotAgentContract[] {
    const q = query.toLowerCase();
    const scored = Array.from(this.agents.values()).map((agent) => {
      let score = 0;
      if (agent.name.toLowerCase().includes(q)) score += 10;
      if (agent.id.toLowerCase().includes(q)) score += 8;
      if (agent.category.toLowerCase().includes(q)) score += 5;
      if (agent.description.toLowerCase().includes(q)) score += 4;
      for (const cap of agent.capabilities) {
        if (q.includes(cap.toLowerCase()) || cap.toLowerCase().includes(q)) {
          score += 6;
        }
      }
      return { agent, score };
    });

    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((s) => s.agent);
  }
}

export const nexusBotRegistry = new NexusBotRegistry();

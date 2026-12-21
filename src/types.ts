export type Split = "2026" | "last3";
export type ViewMode = Split | "blend";
export type MetricSet = { oeff: number; deff: number; poss: number };
export type TeamStats = { name: string; "2026": MetricSet; last3: MetricSet };
export type TeamRef = { code: string | null; name: string };
export type Game = {
  id: string;
  slate_date: string;
  start_time: string;
  status: "scheduled" | "live" | "final";
  home: TeamRef;
  away: TeamRef;
  score?: { home: number | null; away: number | null };
  mapping_error?: string[];
  projections?: Partial<Record<Split, { home: number; away: number }>>;
};
export type Bundle = {
  last_updated: string;
  health_checked_at?: string;
  timezone: "Europe/Istanbul";
  source_status: "live" | "cached" | "fallback_demo";
  sources?: Record<string, { status: string; message: string | null }>;
  games: Game[];
  teams: Record<string, TeamStats>;
};

export type Projection = {
  home: number;
  away: number;
  homeNormalized: boolean;
  awayNormalized: boolean;
};

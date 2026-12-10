export type UnlockMode = "fill" | "countdown";
export type SessionStatus = "lobby" | "armed" | "unlocked";

export interface SessionRow {
  id: string;
  required_phones: number;
  mode: UnlockMode;
  status: SessionStatus;
  countdown_ends_at: string | null;
  unlocked_at: string | null;
  created_at: string;
}

export interface ParticipantRow {
  id: string;
  session_id: string;
  nickname: string;
  tapped: boolean;
  joined_at: string;
}

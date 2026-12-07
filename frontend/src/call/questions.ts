export interface ClassroomQuestion {
  id: string;
  author: string;
  text: string;
  createdAt: number;
  answer?: string;
  votes: number;
}

export type QuestionAction =
  | { action: "list" }
  | { action: "ask"; text: string }
  | { action: "vote"; id: string; selected: boolean }
  | { action: "answer"; id: string; text: string }
  | { action: "remove"; id: string };

export interface QuestionResponse {
  questions?: ClassroomQuestion[];
  votedIds?: string[];
}
